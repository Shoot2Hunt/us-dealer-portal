import "server-only";
import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import type { User } from "@/lib/db";
import { audit } from "@/lib/audit";
import { BRANDS } from "@/lib/brands";
import { deleteFromTrash, trashSanityDocument } from "@/lib/trash";
import { sanity } from "@/sanity/content";
import { dataset, projectId } from "@/sanity/env";
import { assetIdFromUrl, keyOf, SECTION_TYPES, urlFromAssetId } from "./content-defs";
import { cleanValues, valueFields, type CollectionDef, type Field, type Values } from "./defs";
import type { LinkPage } from "./content-defs";
import type { SaveMode } from "./save-mode";
import type { SaveResult } from "./server";

/**
 * Public content kept in Sanity, read and saved for the admin pages (content-defs.ts). The same
 * documents Studio edits: a document's draft, if it has one, is `drafts.<id>` beside it. Fields
 * these forms don't know about are left as they are.
 */

type Doc = Record<string, unknown> & { _id: string; _type: string; _rev: string; _updatedAt: string; _createdAt: string };
type Pair = { published: Doc | null; draft: Doc | null };

const ID = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/;
const draftId = (id: string) => `drafts.${id}`;
const publishedId = (id: string) => id.replace(/^drafts\./, "");
const NO_TOKEN = "Content can't be saved on this site yet (SANITY_API_WRITE_TOKEN is missing).";

/** Straight from Sanity, drafts included, with nothing cached. */
const read = <T,>(query: string, params: Record<string, unknown>) =>
  sanity.withConfig({ token: process.env.SANITY_API_WRITE_TOKEN || process.env.SANITY_API_READ_TOKEN }).fetch<T>(query, params, { perspective: "raw", cache: "no-store" });

async function getPair(type: string, id: string): Promise<Pair> {
  const docs = await read<Doc[]>(`*[_type == $type && _id in $ids]`, { type, ids: [id, draftId(id)] });
  return { published: docs.find((d) => d._id === id) ?? null, draft: docs.find((d) => d._id === draftId(id)) ?? null };
}

// ---------------------------------------------------------------- Document ↔ form values

const imageRef = (v: unknown) => (v as { asset?: { _ref?: unknown } } | null | undefined)?.asset?._ref;
const imageUrl = (v: unknown) => urlFromAssetId(imageRef(v), projectId, dataset);

/** What the portal does with a section's blank switches and choices, so the form shows the same. */
function sectionDefaults(s: Values): Values {
  const out = { ...s };
  for (const f of SECTION_TYPES[String(s._type)]?.fields ?? []) if ("default" in f && f.default !== undefined) out[f.name] ??= f.default;
  return out;
}

function toValues(def: CollectionDef, { published, draft }: Pair): Values {
  const doc = (draft ?? published)!;
  const out: Values = { id: publishedId(doc._id), updatedAt: doc._updatedAt, createdAt: (published ?? draft)!._createdAt, published: !!published, draft: !!draft };
  for (const f of valueFields(def)) {
    const v = doc[f.name];
    if (f.type === "image") out[f.name] = imageUrl(v);
    else if (f.name === "slug") out[f.name] = (v as { current?: string } | undefined)?.current ?? null;
    else if (f.name === "sections" && Array.isArray(v)) out[f.name] = v.map((s: Values) => ({ ...sectionDefaults(s), ...(s.image ? { image: imageUrl(s.image) } : {}) }));
    // An announcement without the switch isn't shown (getAnnouncements), whatever a new one starts as.
    else if (def.key === "announcement" && f.name === "active") out[f.name] = v === true;
    else if (v !== undefined && v !== null) out[f.name] = v;
    else out[f.name] = f.type === "custom" ? (f.empty ?? null) : f.type === "boolean" || f.type === "select" || f.type === "number" ? (f.default ?? (f.type === "boolean" ? false : null)) : f.type === "rows" || f.type === "tags" ? [] : null;
  }
  return out;
}

/** The same picture keeps its crop and focus point, which only Studio can set. */
function toImage(url: unknown, before: unknown) {
  const ref = assetIdFromUrl(url);
  if (!ref) return undefined;
  return imageRef(before) === ref ? before : { _type: "image", asset: { _type: "reference", _ref: ref } };
}

/** Rows as Sanity keeps them: each with a key and a type, and no blank fields. */
function toRows(f: Extract<Field, { type: "rows" }>, rows: Values[]): Values[] {
  return rows.map((r) => {
    const out: Values = { _key: keyOf({}), _type: f.rowType };
    for (const sub of f.fields) {
      const v = r[sub.name];
      if (v !== null && v !== undefined) out[sub.name] = sub.type === "rows" ? toRows(sub, v as Values[]) : v;
    }
    return out;
  });
}

function toFields(def: CollectionDef, values: Values, before: Doc | null): Values {
  const out: Values = {};
  for (const f of valueFields(def)) {
    const v = values[f.name];
    if (f.type === "image") out[f.name] = toImage(v, before?.[f.name]);
    else if (f.name === "slug") out[f.name] = v ? { _type: "slug", current: v } : undefined;
    else if (f.name === "sections") {
      const old = new Map(((before?.sections as Values[] | undefined) ?? []).map((s) => [s._key, s.image]));
      out[f.name] = (v as Values[]).map((s) => {
        const links = Array.isArray(s.links) ? { links: (s.links as Values[]).map((l) => ({ ...l, _key: keyOf(l), _type: "contactLink" })) } : {};
        return { ...s, ...links, ...(s.image ? { image: toImage(s.image, old.get(s._key)) } : {}) };
      });
    } else if (f.type === "rows") out[f.name] = toRows(f, (v as Values[] | null) ?? []);
    else out[f.name] = v ?? undefined;
  }
  return out;
}

// ---------------------------------------------------------------- Reads

const SORT: Record<string, (a: Values, b: Values) => number> = {
  brand: (a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0),
  page: (a, b) => String(a.title ?? "").localeCompare(String(b.title ?? "")),
  post: (a, b) => String(b.publishedAt ?? b.createdAt).localeCompare(String(a.publishedAt ?? a.createdAt)),
  announcement: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
};

/** A brand for a store this portal doesn't sell belongs to something else (getBrands skips it too). */
const ours = (def: CollectionDef, v: Values) => def.key !== "brand" || BRANDS.some((b) => b.key === v.storeKey);

export async function listContent(def: CollectionDef): Promise<Values[]> {
  const pairs = new Map<string, Pair>();
  // Lists don't show what's written on a page or blog post, which can be long.
  const fields = def.drafts ? `{..., "body": null, "html": null, "css": null}` : "";
  for (const d of await read<Doc[]>(`*[_type == $type]${fields}`, { type: def.key })) {
    const id = publishedId(d._id);
    const pair = pairs.get(id) ?? { published: null, draft: null };
    pair[d._id === id ? "published" : "draft"] = d;
    pairs.set(id, pair);
  }
  return [...pairs.values()].map((p) => toValues(def, p)).filter((v) => ours(def, v)).sort(SORT[def.key]);
}

export async function getContent(def: CollectionDef, id: string): Promise<Values | null> {
  if (!ID.test(id) || id.startsWith("drafts.")) return null;
  const pair = await getPair(def.key, id);
  if (!pair.published && !pair.draft) return null;
  const values = toValues(def, pair);
  return ours(def, values) ? values : null;
}

/** A settings document, or its defaults when it was never saved. */
export async function getContentSettings(def: CollectionDef): Promise<Values> {
  return (await getContent(def, def.key)) ?? cleanValues(def, {}).values;
}

/** Published pages, for the link picker. */
export const linkablePages = () => read<LinkPage[]>(`*[_type == "page" && !(_id in path("drafts.**")) && defined(slug.current)] | order(title asc){"id": _id, "title": coalesce(title, slug.current), "slug": slug.current}`, {});

// ---------------------------------------------------------------- Writes

const fail = (status: 400 | 404 | 409, error: string, errors?: Record<string, string>): SaveResult => ({ ok: false, status, error, errors });

/** One page or blog post per address, one brand per store. */
async function clash(def: CollectionDef, values: Values, id: string): Promise<Record<string, string>> {
  const taken = (filter: string, value: unknown) => read<number>(`count(*[_type == $type && !(_id in $ids) && ${filter} == $value])`, { type: def.key, ids: [id, draftId(id)], value });
  if (def.drafts && (await taken("slug.current", values.slug))) return { slug: `Another ${def.singular.toLowerCase()} (or a draft of one) already uses this address` };
  if (def.key === "brand" && (await taken("storeKey", values.storeKey))) return { storeKey: "This store already has a brand. Edit that one instead." };
  return {};
}

/** What Sanity said no to, in words. Anything unexpected is thrown, logged and answered as an error. */
function refused(err: unknown): SaveResult {
  const e = err as { statusCode?: number; message?: string };
  if (e.statusCode === 409 && /referenc/i.test(e.message ?? "")) return fail(400, "Something still links to this, or it links to something that isn't published. Check the header menu and its sections.");
  if (e.statusCode === 409) return fail(409, "Someone else saved changes to this since you opened it. Reload to see them, then make your change again.");
  if (e.statusCode === 401 || e.statusCode === 403) return fail(400, "Sanity refused the save: SANITY_API_WRITE_TOKEN needs Editor access.");
  throw err;
}

export async function saveContent(user: User, def: CollectionDef, id: string | null, input: Values, baseUpdatedAt?: string, asked: SaveMode = "publish"): Promise<SaveResult> {
  const token = process.env.SANITY_API_WRITE_TOKEN;
  if (!token) return fail(400, NO_TOKEN);
  if (id !== null && (!ID.test(id) || id.startsWith("drafts."))) return fail(404, "Not found");
  const mode = asked === "discard" || def.drafts ? asked : "publish";
  const key = id ?? randomUUID();
  const { published, draft }: Pair = id === null ? { published: null, draft: null } : await getPair(def.key, key);
  const current = draft ?? published;
  if (id !== null && !current && def.kind !== "singleton") return fail(404, `This ${def.singular.toLowerCase()} no longer exists`);
  if (current && baseUpdatedAt && current._updatedAt !== baseUpdatedAt) return refused({ statusCode: 409 });
  // A settings page opened before the first save, which someone else has made since.
  if (current && !baseUpdatedAt && def.kind === "singleton") return refused({ statusCode: 409 });
  // Lists' "Turn on" and the like: never publish someone's half-finished draft along with it.
  if (draft && !baseUpdatedAt) return fail(409, "This has unpublished changes. Open it to publish or discard them first.");

  const tx = sanity.withConfig({ token, useCdn: false }).transaction();
  if (mode === "discard") {
    if (!draft || !published) return fail(400, "There's nothing to go back to: this was never published.");
    tx.delete(draft._id);
  } else {
    const existing = current ? toValues(def, { published, draft }) : null;
    const { values, errors } = cleanValues(def, input, existing);
    const all = Object.keys(errors).length ? errors : await clash(def, values, key);
    if (Object.keys(all).length) return fail(400, Object.values(all)[0]!, all);

    // Everything the document has, with this form's fields replaced.
    const kept = Object.fromEntries(Object.entries(current ?? {}).filter(([k]) => !k.startsWith("_")));
    const next = Object.fromEntries(Object.entries({ ...kept, ...toFields(def, values, current) }).filter(([, v]) => v !== undefined));
    const [target, other] = mode === "publish" ? [published, draft] : [draft, published];
    const targetId = mode === "publish" ? key : draftId(key);
    if (target) {
      const gone = Object.keys(target).filter((k) => !k.startsWith("_") && !(k in next));
      // Only if nobody saved in between: Sanity answers 409 otherwise.
      tx.patch(targetId, (p) => (gone.length ? p.ifRevisionId(target._rev).set(next).unset(gone) : p.ifRevisionId(target._rev).set(next)));
    } else tx.create({ ...next, _id: targetId, _type: def.key });
    if (other && mode !== "draft") tx.delete(other._id);
  }
  try {
    await tx.commit({ visibility: "sync" });
  } catch (err) {
    return refused(err);
  }
  revalidateTag("sanity", { expire: 0 });
  const record = (await getContent(def, key))!;
  await audit(user, id === null ? "data.create" : def.kind === "singleton" ? "settings.update" : "data.update", `${def.key}:${key}`, { mode, summary: def.row?.(record).title });
  return { ok: true, id: key, record };
}

/** To the trash first, as Studio does: the document is only deleted once its copy is safely kept. */
export async function deleteContent(user: User, def: CollectionDef, id: string): Promise<SaveResult> {
  const token = process.env.SANITY_API_WRITE_TOKEN;
  if (!token) return fail(400, NO_TOKEN);
  const record = await getContent(def, id);
  if (!record) return fail(404, `This ${def.singular.toLowerCase()} no longer exists`);
  const { published, draft } = await getPair(def.key, id);
  const kept = await trashSanityDocument(user, { type: def.key, documentId: id, title: def.row?.(record).title || def.singular, snapshot: { published, draft } });
  try {
    const tx = sanity.withConfig({ token, useCdn: false }).transaction();
    for (const d of [published, draft]) if (d) tx.delete(d._id);
    await tx.commit({ visibility: "sync" });
  } catch (err) {
    await deleteFromTrash(user, { ids: [kept] }, true);
    return refused(err);
  }
  revalidateTag("sanity", { expire: 0 });
  return { ok: true, id, record };
}
