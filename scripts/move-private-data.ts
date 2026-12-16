/**
 * Moves the private data out of Sanity (where the free plan's public dataset lets anyone with
 * the project ID read it) into Postgres, where Studio now edits it through /api/admin/data.
 *
 *   npm run db:push                          create the new tables first
 *   npm run move-private-data -- --dry-run   show what would be copied, write nothing
 *   npm run move-private-data                copy Sanity → Postgres (safe to repeat: rows already copied are kept)
 *   npm run move-private-data -- --delete    copy, check every copy, then delete the originals from Sanity
 *
 * Copies: contact messages, discount codes, promotions, custom plugins (their uploaded files are
 * read into the code field), the payment, security and plugin settings, and, for this portal's
 * brands (src/lib/brands.ts), product settings and the brands' private fields (dealer discount,
 * notification emails, SOT categories, shipping restrictions). Product settings and brand rules
 * for other stores are leftovers from before this portal was split off: not copied. Only published versions are copied. A draft that was never published is
 * copied switched off, and edits that were never published are listed so you can redo them.
 *
 * --delete removes what is confirmed in Postgres: those documents (and their drafts), the private
 * fields on each brand, and the uploaded plugin files. The other stores' leftover product settings
 * and brand rules are deleted too (this dataset is used by this portal only). Promotion banner images stay in
 * Sanity (dealers see them anyway). Needs SANITY_API_WRITE_TOKEN (an Editor token).
 */
import { existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { inArray } from "drizzle-orm";
import { brandRules, contactMessages, customPlugins, discountCodes, portalSettings, productSettings, promotions } from "../src/lib/db/schema";
import { cleanValues, COLLECTIONS, valueFields, type CollectionDef, type Values } from "../src/lib/admin-data/defs";
import { BRANDS } from "../src/lib/brands";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const DRY = process.argv.includes("--dry-run");
const DELETE = process.argv.includes("--delete") && !DRY;
const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || "production";
const token = process.env.SANITY_API_WRITE_TOKEN || process.env.SANITY_API_READ_TOKEN;

if (!process.env.DATABASE_URL || !projectId) {
  console.error("Needs DATABASE_URL and NEXT_PUBLIC_SANITY_PROJECT_ID (in .env.local).");
  process.exit(1);
}
if (DELETE && !process.env.SANITY_API_WRITE_TOKEN) {
  console.error("--delete needs SANITY_API_WRITE_TOKEN: an Editor token from sanity.io/manage → API → Tokens.");
  process.exit(1);
}

const db = drizzle(neon(process.env.DATABASE_URL));
/** Sanity's HTTP API (raw perspective: drafts included). */
const API = `https://${projectId}.api.sanity.io/v2026-11-01/data`;
const auth: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
const sanity = {
  async fetch<T>(query: string, params: Record<string, unknown> = {}): Promise<T> {
    const qs = new URLSearchParams({ query, perspective: "raw" });
    for (const [k, v] of Object.entries(params)) qs.set(`$${k}`, JSON.stringify(v));
    const res = await globalThis.fetch(`${API}/query/${dataset}?${qs}`, { headers: auth });
    if (!res.ok) throw new Error(`Sanity query failed (${res.status}): ${await res.text()}`);
    return ((await res.json()) as { result: T }).result;
  },
  async mutate(mutations: Record<string, unknown>[]) {
    const res = await globalThis.fetch(`${API}/mutate/${dataset}?visibility=async`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ mutations }),
    });
    if (!res.ok) throw new Error(`Sanity change failed (${res.status}): ${await res.text()}`);
  },
};

type Doc = Values & { _id: string; _type: string };
/** Stores this portal sells. Other stores' product settings and brand rules are leftovers. */
const OWN = new Set<string>(BRANDS.map((b) => b.key));
const warnings: string[] = [];
const warn = (s: string) => warnings.push(s);

const publishedId = (id: string) => id.replace(/^drafts\./, "");
const isDraft = (id: string) => id.startsWith("drafts.");
const date = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);

/**
 * One version per document: the published one, or the draft (switched off) when it was never
 * published. Lists documents whose draft has changes that were never published.
 */
function pickVersions(docs: Doc[], label: (d: Doc) => string, quiet: (d: Doc) => boolean = () => false): { doc: Doc; draftOnly: boolean }[] {
  const byId = new Map<string, { published?: Doc; draft?: Doc }>();
  for (const d of docs) {
    if (d._id.startsWith("versions.")) continue;
    const id = publishedId(d._id);
    const e = byId.get(id) ?? {};
    if (isDraft(d._id)) e.draft = d;
    else e.published = d;
    byId.set(id, e);
  }
  const out: { doc: Doc; draftOnly: boolean }[] = [];
  for (const [id, { published, draft }] of byId) {
    if (published) {
      if (draft && !quiet(published)) warn(`${label(published)}: has unpublished changes in Studio that were not copied. Redo them in the new form.`);
      out.push({ doc: published, draftOnly: false });
    } else if (draft) {
      if (!quiet(draft)) warn(`${label(draft)}: was an unpublished draft, copied switched off.`);
      out.push({ doc: { ...draft, _id: id }, draftOnly: true });
    }
  }
  return out;
}

/** Check a record with the same rules Studio uses. Returns the database row, or null (with a warning). */
function cleaned(def: CollectionDef, values: Values, label: string): Record<string, unknown> | null {
  const { values: v, errors } = cleanValues(def, values);
  const problems = Object.entries(errors);
  if (problems.length) {
    warn(`${label}: NOT copied (${problems.map(([k, e]) => `${k}: ${e}`).join("; ")}). Re-enter it in Studio.`);
    return null;
  }
  const row: Record<string, unknown> = {};
  for (const f of valueFields(def)) row[f.name] = f.type === "datetime" ? date(v[f.name]) : v[f.name];
  return row;
}

async function insert(name: string, table: Parameters<typeof db.insert>[0], rows: Record<string, unknown>[]) {
  if (DRY) return console.log(`  ${name}: ${rows.length} to copy`);
  let added = 0;
  for (const row of rows) {
    const r = await db.insert(table).values(row as never).onConflictDoNothing().returning();
    added += r.length;
  }
  console.log(`  ${name}: ${rows.length} found, ${added} added${rows.length - added ? `, ${rows.length - added} already there (or a clash, kept as is)` : ""}`);
}

const pick = (doc: Values | undefined | null, keys: string[]) => Object.fromEntries(keys.filter((k) => doc && doc[k] !== undefined).map((k) => [k, doc![k]]));

async function main() {
  console.log(`Sanity project ${projectId}, dataset ${dataset} → Postgres\n`);
  const fetch = <T>(q: string, params?: Record<string, unknown>) => sanity.fetch<T>(q, params);

  // --- Contact messages -------------------------------------------------------------
  const contact = pickVersions(await fetch<Doc[]>(`*[_type == "contactSubmission"]`), (d) => `Contact message from ${String(d.email ?? d._id)}`);
  await insert(
    "Contact messages",
    contactMessages,
    contact.map(({ doc: d }) => ({
      id: d._id,
      status: ["new", "in_progress", "resolved"].includes(String(d.status)) ? d.status : "new",
      internalNotes: d.internalNotes ?? null,
      submittedAt: date(d.submittedAt) ?? date(d._createdAt) ?? new Date(),
      name: String(d.name ?? ""),
      email: String(d.email ?? ""),
      company: d.company ?? null,
      phone: d.phone ?? null,
      topic: d.topic ?? null,
      message: String(d.message ?? ""),
      isDealer: d.isDealer === true,
      page: d.page ?? null,
      ipHash: d.ipHash ?? null,
      createdAt: date(d._createdAt) ?? new Date(),
      updatedAt: date(d._updatedAt) ?? new Date(),
    })),
  );

  // --- Discount codes ---------------------------------------------------------------
  const codes = pickVersions(await fetch<Doc[]>(`*[_type == "discountCode"]`), (d) => `Discount code ${String(d.code ?? d._id)}`);
  await insert(
    "Discount codes",
    discountCodes,
    codes
      .map(({ doc: d, draftOnly }) => {
        const row = cleaned(COLLECTIONS.discountCodes, { ...pick(d, ["code", "description", "type", "value", "startsAt", "endsAt", "minSubtotal", "maxUses", "maxUsesPerDealer", "brands", "categories", "skus"]), active: d.active !== false && !draftOnly }, `Discount code ${String(d.code ?? d._id)}`);
        return row && { ...row, id: d._id };
      })
      .filter((r) => r !== null),
  );

  // --- Promotions -------------------------------------------------------------------
  const promos = pickVersions(await fetch<Doc[]>(`*[_type == "promotion"]{..., "imageUrl": image.asset->url}`), (d) => `Promotion "${String(d.title ?? d._id)}"`);
  await insert(
    "Promotions",
    promotions,
    promos
      .map(({ doc: d, draftOnly }) => {
        const row = cleaned(COLLECTIONS.promotions, { ...pick(d, ["title", "summary", "imageUrl", "startsAt", "endsAt", "percentOff", "brands", "categories", "skus", "sortOrder"]), active: d.active !== false && !draftOnly }, `Promotion "${String(d.title ?? d._id)}"`);
        return row && { ...row, id: d._id, createdAt: date(d._createdAt) ?? new Date() };
      })
      .filter((r) => r !== null),
  );

  // --- Product settings -------------------------------------------------------------
  const allOverrides = pickVersions(
    await fetch<Doc[]>(`*[_type == "productOverride"]{..., "store": brand->storeKey}`),
    (d) => `Product setting ${String(d.label ?? d.sku ?? d._id)}`,
    (d) => !OWN.has(String(d.store)),
  );
  const overrides = allOverrides.filter((o) => OWN.has(String(o.doc.store)));
  const leftoverOverrides = allOverrides.filter((o) => !OWN.has(String(o.doc.store)));
  if (leftoverOverrides.length) console.log(`  (${leftoverOverrides.length} product setting(s) for stores this portal doesn't sell: not copied)`);
  await insert(
    "Product settings",
    productSettings,
    overrides
      .map(({ doc: d, draftOnly }) => {
        const label = `Product setting ${String(d.label ?? d.sku ?? d._id)}`;
        if (draftOnly) {
          warn(`${label}: was never published, so it was never live. Not copied.`);
          return null;
        }
        const row = cleaned(COLLECTIONS.productSettings, pick(d, ["store", "productId", "variationId", "sku", "label", "hidden", "dealerPrice", "saleStarts", "saleEnds", "minQuantity", "featured", "dealerNote"]), label);
        return row && { ...row, id: d._id };
      })
      .filter((r) => r !== null),
  );

  // --- Custom plugins ---------------------------------------------------------------
  const plugins = pickVersions(await fetch<Doc[]>(`*[_type == "customPlugin"]{..., "slug": slug.current, "fileUrl": file.asset->url, "fileExt": file.asset->extension}`), (d) => `Custom plugin "${String(d.name ?? d._id)}"`);
  const pluginRows: Record<string, unknown>[] = [];
  for (const { doc: d, draftOnly } of plugins) {
    let code = typeof d.code === "string" ? d.code : "";
    if (d.source !== "paste" && typeof d.fileUrl === "string") {
      const res = await globalThis.fetch(d.fileUrl);
      code = res.ok ? await res.text() : "";
      if (!res.ok) warn(`Custom plugin "${String(d.name)}": couldn't download its file (${res.status}); copied without code.`);
      if (d.kind === "script" && d.fileExt === "js") code = `<script>\n${code.replace(/<\/script/gi, "<\\/script")}\n</script>`;
    }
    const row = cleaned(
      COLLECTIONS.customPlugins,
      { ...pick(d, ["name", "description", "kind", "showAsPage", "slug", "menuLabel", "menuIcon", "embeds", "audience", "height", "shareProfile", "scriptScope", "acknowledged"]), code, enabled: d.enabled === true && !draftOnly },
      `Custom plugin "${String(d.name ?? d._id)}"`,
    );
    if (row) pluginRows.push({ ...row, id: d._id });
  }
  await insert("Custom plugins", customPlugins, pluginRows);

  // --- Brand rules (the private fields on each brand) --------------------------------
  const allBrands = pickVersions(await fetch<Doc[]>(`*[_type == "brand"]`), (d) => `Brand ${String(d.name ?? d._id)}`, () => true).filter((b) => !b.draftOnly && typeof b.doc.storeKey === "string");
  const brands = allBrands.filter((b) => OWN.has(String(b.doc.storeKey)));
  if (allBrands.length > brands.length) console.log(`  (${allBrands.length - brands.length} brand(s) this portal doesn't sell: their rules aren't copied)`);
  await insert(
    "Brand rules",
    brandRules,
    brands
      .map(({ doc: d }) => {
        const row = cleaned(COLLECTIONS.brandRules, pick(d, ["notificationEmails", "dealerDiscountPercent", "sotRequiredCategories", "shippingRestrictions"]), `Brand ${String(d.name)}`);
        return row && { ...row, id: d.storeKey };
      })
      .filter((r) => r !== null),
  );

  // --- Settings ---------------------------------------------------------------------
  const single = async (id: string) => (await fetch<Doc[]>(`*[_id == $id]`, { id }))[0] ?? null;
  const [payment, security, pluginSet] = await Promise.all([single("paymentSettings"), single("securitySettings"), single("pluginSettings")]);
  const a = (pluginSet?.analytics ?? {}) as Values;
  const c = (pluginSet?.cookieConsent ?? {}) as Values;
  const m = (pluginSet?.maintenance ?? {}) as Values;
  const settingsRows: { key: string; value: Record<string, unknown> }[] = [];
  const addSettings = (def: CollectionDef, doc: Values | null, values: Values) => {
    if (!doc) return;
    const { values: v, errors } = cleanValues(def, values);
    for (const [k, e] of Object.entries(errors)) warn(`${def.title}: ${k}: ${e}. Check it in Studio.`);
    settingsRows.push({ key: def.key, value: v });
  };
  addSettings(COLLECTIONS.paymentSettings, payment, pick(payment, valueFields(COLLECTIONS.paymentSettings).map((f) => f.name)));
  addSettings(COLLECTIONS.securitySettings, security, pick(security, valueFields(COLLECTIONS.securitySettings).map((f) => f.name)));
  addSettings(COLLECTIONS.pluginSettings, pluginSet, {
    analyticsEnabled: a.enabled,
    ga4Id: a.ga4Id,
    gtmId: a.gtmId,
    metaPixelId: a.metaPixelId,
    cookieConsentEnabled: c.enabled,
    cookieMessage: c.message,
    cookieAcceptLabel: c.acceptLabel,
    cookieDeclineLabel: c.declineLabel,
    cookieShowPrivacyLink: c.showPrivacyLink,
    maintenanceEnabled: m.enabled,
    maintenanceTitle: m.title,
    maintenanceMessage: m.message,
    maintenanceUntil: m.until,
  });
  await insert("Settings", portalSettings, settingsRows);

  if (warnings.length) {
    console.log("\nCheck these:");
    for (const w of warnings) console.log(`  - ${w}`);
  }

  if (DRY) return console.log("\nDry run: nothing was written.");
  if (!DELETE) {
    console.log("\nCopied. Check the portal and Studio, then run again with --delete to remove the originals from Sanity.");
    return;
  }

  // --- Delete from Sanity: only what is confirmed in Postgres -------------------------
  console.log("\nDeleting from Sanity what is now in Postgres…");
  const has = async (table: typeof contactMessages | typeof discountCodes | typeof promotions | typeof productSettings | typeof customPlugins | typeof brandRules, ids: string[]) => {
    if (!ids.length) return new Set<string>();
    const found = new Set<string>();
    for (let i = 0; i < ids.length; i += 500) {
      const rows = await db.select({ id: table.id }).from(table).where(inArray(table.id, ids.slice(i, i + 500)));
      rows.forEach((r) => found.add(r.id));
    }
    return found;
  };
  const docIds: string[] = [];
  const keep: string[] = [];
  const confirm = async (table: Parameters<typeof has>[0], list: { doc: Doc }[], what: string) => {
    const ids = list.map((x) => x.doc._id);
    const found = await has(table, ids);
    for (const id of ids) (found.has(id) ? docIds : keep).push(`${what} ${id}`);
  };
  await confirm(contactMessages, contact, "contactSubmission");
  await confirm(discountCodes, codes, "discountCode");
  await confirm(promotions, promos, "promotion");
  await confirm(productSettings, overrides, "productOverride");
  // Other stores' product settings: leftovers, never copied.
  for (const o of leftoverOverrides) docIds.push(`productOverride ${o.doc._id}`);
  await confirm(customPlugins, plugins, "customPlugin");

  const savedKeys = new Set((await db.select({ key: portalSettings.key }).from(portalSettings)).map((r) => r.key));
  for (const id of ["paymentSettings", "securitySettings", "pluginSettings"]) if (savedKeys.has(id)) docIds.push(`settings ${id}`);
  const rulesSaved = await has(brandRules, brands.map((b) => String(b.doc.storeKey)));

  // Plugin files: deleted after the documents that reference them.
  const fileAssets = (await fetch<string[]>(`*[_type == "customPlugin" && defined(file.asset._ref)].file.asset._ref`)).filter(Boolean);

  const mutations: Record<string, unknown>[] = [];
  for (const entry of docIds) {
    const id = entry.split(" ")[1]!;
    mutations.push({ delete: { id } }, { delete: { id: `drafts.${id}` } });
  }
  const PRIVATE_BRAND_FIELDS = ["notificationEmails", "dealerDiscountPercent", "sotRequiredCategories", "shippingRestrictions"];
  for (const b of allBrands) {
    // This portal's brands need their rules safely in Postgres first; other brands' are leftovers.
    if (OWN.has(String(b.doc.storeKey)) && !rulesSaved.has(String(b.doc.storeKey))) {
      keep.push(`brand ${b.doc._id} (its rules aren't in Postgres)`);
      continue;
    }
    mutations.push({ patch: { id: b.doc._id, unset: PRIVATE_BRAND_FIELDS } });
    const draft = await fetch<string | null>(`*[_id == $id][0]._id`, { id: `drafts.${b.doc._id}` });
    if (draft) mutations.push({ patch: { id: `drafts.${b.doc._id}`, unset: PRIVATE_BRAND_FIELDS } });
  }
  for (let i = 0; i < mutations.length; i += 100) await sanity.mutate(mutations.slice(i, i + 100));
  for (const asset of new Set(fileAssets)) {
    try {
      // Deleting the asset document deletes the file from Sanity's CDN.
      await sanity.mutate([{ delete: { id: asset } }]);
    } catch (err) {
      warn(`Couldn't delete plugin file ${asset}: ${err instanceof Error ? err.message : err}. Delete it in Studio → Media, or leave it.`);
    }
  }

  console.log(`  Deleted ${docIds.length} documents, cleared private fields on ${allBrands.length - keep.filter((k) => k.startsWith("brand ")).length} brand(s), removed ${new Set(fileAssets).size} plugin file(s).`);
  if (keep.length) {
    console.log("  Left in Sanity (not found in Postgres, so not deleted):");
    for (const k of keep) console.log(`    - ${k}`);
  }
  console.log("\nDone. Sanity keeps a short history of deleted documents, visible only to project members (not the public API).");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
