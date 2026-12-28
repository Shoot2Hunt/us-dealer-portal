import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { CollectionDef } from "@/lib/admin-data/defs";

/** Saving content to Sanity, against a stand-in for its client: what would be sent, for each kind of save. */

process.env.NEXT_PUBLIC_SANITY_PROJECT_ID = "abc123";
process.env.NEXT_PUBLIC_SANITY_DATASET = "production";
process.env.SANITY_API_WRITE_TOKEN = "test";
delete process.env.DATABASE_URL;

type Doc = Record<string, unknown> & { _id: string; _type: string };
let docs: Doc[] = [];
let sent: Record<string, unknown>[] = [];
let count = 0;

function transaction() {
  const ops: (() => void)[] = [];
  const tx = {
    create: (d: Doc) => (ops.push(() => { sent.push({ create: d._id }); docs.push({ ...d, _rev: "new", _updatedAt: "t2", _createdAt: "t2" }); }), tx),
    delete: (id: string) => (ops.push(() => { sent.push({ delete: id }); docs = docs.filter((d) => d._id !== id); }), tx),
    patch: (id: string, build: (p: unknown) => unknown) => {
      const p: Record<string, unknown> = {};
      const api = { ifRevisionId: (r: string) => ((p.rev = r), api), set: (v: object) => ((p.set = v), api), unset: (v: string[]) => ((p.unset = v), api) };
      build(api);
      ops.push(() => {
        const doc = docs.find((d) => d._id === id)!;
        if (doc._rev !== p.rev) throw Object.assign(new Error("revision"), { statusCode: 409 });
        sent.push({ patch: id, ...p });
        Object.assign(doc, p.set, { _rev: "r2", _updatedAt: "t2" });
        for (const k of (p.unset as string[] | undefined) ?? []) delete doc[k];
      });
      return tx;
    },
    commit: async () => ops.forEach((run) => run()),
  };
  return tx;
}

const fake = {
  fetch: async (query: string, p: { type: string; ids?: string[]; id?: string }) => (query.startsWith("count(") ? count : structuredClone(docs.filter((d) => d._type === p.type && (!p.ids || p.ids.includes(d._id))))),
  transaction,
};
let brand: CollectionDef, headerSettings: CollectionDef, page: CollectionDef, post: CollectionDef;
type Records = typeof import("@/lib/admin-data/content-records");
let records: Records;
const getContent: Records["getContent"] = (...a) => records.getContent(...a);
const getContentSettings: Records["getContentSettings"] = (...a) => records.getContentSettings(...a);
const listContent: Records["listContent"] = (...a) => records.listContent(...a);
const saveContent: Records["saveContent"] = (...a) => records.saveContent(...a);

// Loaded here, once the settings above are in place.
before(async () => {
  // Only work inside a running Next.js server, or with a database.
  const stub = (path: string, exports: object) => (require.cache[require.resolve(path)] = { exports, loaded: true } as NodeJS.Module);
  stub("next/cache", { revalidateTag: () => {}, unstable_cache: (fn: unknown) => fn });
  stub("../../src/lib/audit", { audit: async () => {} });
  stub("../../src/lib/trash", {});
  const { sanity } = await import("@/sanity/content");
  (sanity as unknown as { withConfig: () => unknown }).withConfig = () => fake;
  records = await import("@/lib/admin-data/content-records");
  ({ brand, headerSettings, page, post } = await import("@/lib/admin-data/content-defs"));
});
const user = { id: "u1", email: "a@example.com" } as never;

const doc = (d: Doc): Doc => ({ _rev: "r1", _updatedAt: "t1", _createdAt: "t0", ...d });
beforeEach(() => {
  docs = [];
  sent = [];
  count = 0;
});

test("saving keeps fields the form doesn't know, and an image's crop", async () => {
  const ref = "image-0123456789abcdef-200x80-png";
  const logo = { _type: "image", asset: { _type: "reference", _ref: ref }, crop: { top: 0.1 } };
  const { BRANDS } = await import("@/lib/brands");
  docs = [doc({ _id: "b1", _type: "brand", name: "Old", storeKey: BRANDS[0]!.key, logo, website: "https://a.example", oldField: 7 })];
  const before = (await getContent(brand, "b1"))!;
  assert.equal(before.logo, "https://cdn.sanity.io/images/abc123/production/0123456789abcdef-200x80.png");
  assert.equal(before.active, true);
  const r = await saveContent(user, brand, "b1", { ...before, name: "New", website: "" }, "t1");
  assert.ok(r.ok);
  const saved = docs[0]!;
  assert.equal(saved.name, "New");
  assert.deepEqual(saved.logo, logo);
  assert.equal(saved.oldField, 7);
  assert.ok(!("website" in saved));
  assert.deepEqual(sent.map((s) => Object.keys(s)[0]), ["patch"]);
});

test("a page can be drafted, published, unpublished and have its draft thrown away", async () => {
  const made = await saveContent(user, page, null, { title: "FAQ", slug: "faq" }, undefined, "draft");
  assert.ok(made.ok);
  const id = made.id;
  assert.equal(docs[0]!._id, `drafts.${id}`);
  assert.deepEqual([made.record.published, made.record.draft], [false, true]);

  const live = await saveContent(user, page, id, { ...made.record, title: "FAQs" }, "t2");
  assert.ok(live.ok);
  assert.deepEqual(docs.map((d) => [d._id, d.title]), [[id, "FAQs"]]);
  assert.deepEqual(docs[0]!.slug, { _type: "slug", current: "faq" });

  const edited = await saveContent(user, page, id, { ...live.record, title: "Changed" }, "t2", "draft");
  assert.ok(edited.ok);
  assert.equal(docs.find((d) => d._id === id)!.title, "FAQs");
  assert.equal(edited.record.title, "Changed");

  // A list's bulk change never publishes half-finished work.
  assert.equal((await saveContent(user, page, id, { title: "Bulk" })).ok, false);

  const back = await saveContent(user, page, id, {}, "t2", "discard");
  assert.ok(back.ok);
  assert.equal(back.record.title, "FAQs");
  assert.equal((await saveContent(user, page, id, {}, "t2", "discard")).ok, false);

  assert.ok((await saveContent(user, page, id, back.record, "t2", "unpublish")).ok);
  assert.deepEqual(docs.map((d) => d._id), [`drafts.${id}`]);
});

test("a blog post keeps its picture and date, and its address is checked", async () => {
  const cover = "https://cdn.sanity.io/images/abc123/production/0123456789abcdef-1200x600.jpg";
  const made = await saveContent(user, post, null, { title: "News", slug: "news", cover, publishedAt: "2026-12-01T15:00:00.000Z", author: "Sales" });
  assert.ok(made.ok);
  assert.equal(docs[0]!._type, "post");
  assert.deepEqual(docs[0]!.cover, { _type: "image", asset: { _type: "reference", _ref: "image-0123456789abcdef-1200x600-jpg" } });
  assert.deepEqual([made.record.cover, made.record.publishedAt, made.record.published], [cover, "2026-12-01T15:00:00.000Z", true]);
  count = 1;
  const taken = await saveContent(user, post, null, { title: "Other", slug: "news" });
  assert.ok(!taken.ok && /blog post/.test(taken.errors?.slug ?? ""));
});

test("someone else's save and a taken address are refused", async () => {
  docs = [doc({ _id: "p1", _type: "page", title: "A", slug: { current: "a" } })];
  const stale = await saveContent(user, page, "p1", { title: "B", slug: "a" }, "earlier");
  assert.equal(!stale.ok && stale.status, 409);
  count = 1;
  const taken = await saveContent(user, page, "p1", { title: "B", slug: "b" }, "t1");
  assert.ok(!taken.ok && taken.errors?.slug);
  assert.equal(docs[0]!.title, "A");
  assert.equal(await getContent(page, "drafts.p1"), null);
});

test("settings start from their defaults, and rows get what Sanity needs", async () => {
  assert.equal((await getContentSettings(headerSettings)).sticky, true);
  docs = [doc({ _id: "headerSettings", _type: "headerSettings", menuAlign: "center", sections: [{ _type: "promoSection", _key: "k1", heading: "Hi" }] })];
  const h = await getContentSettings(headerSettings);
  // What the portal does with the blanks.
  assert.deepEqual((h.sections as Record<string, unknown>[])[0], { _type: "promoSection", _key: "k1", heading: "Hi", enabled: true, color: "dark", position: "below" });
  assert.equal((await saveContent(user, headerSettings, "headerSettings", h)).ok, false, "made by someone else since");
  const r = await saveContent(user, headerSettings, "headerSettings", { ...h, menu: [{ label: "Cart", link: { kind: "portal", path: "/cart" } }], links: [{ label: "Old", href: "/x" }] }, "t1");
  assert.ok(r.ok);
  const saved = docs[0] as unknown as { menuAlign: string; menu: { _type: string; _key: string }[]; links: { _type: string; _key: string }[] };
  assert.equal(saved.menuAlign, "center");
  assert.equal(saved.menu[0]!._type, "menuItem");
  assert.equal(saved.links[0]!._type, "navLink");
  assert.ok(saved.links[0]!._key);
});

test("lists pair a document with its draft and skip other portals' brands", async () => {
  docs = [doc({ _id: "p1", _type: "page", title: "A" }), doc({ _id: "drafts.p1", _type: "page", title: "A2" }), doc({ _id: "drafts.p2", _type: "page", title: "B" }), doc({ _id: "b9", _type: "brand", name: "X", storeKey: "not-ours" })];
  assert.deepEqual((await listContent(page)).map((v) => [v.id, v.title, v.published, v.draft]), [["p1", "A2", true, true], ["p2", "B", false, true]]);
  assert.deepEqual(await listContent(brand), []);
});
