import { test } from "node:test";
import assert from "node:assert/strict";
import { assetIdFromUrl, categoryHref, categoryOf, cleanBody, cleanLink, headerSettings, hrefToLink, linkToHref, page, slugify, urlFromAssetId } from "@/lib/admin-data/content-defs";
import { cleanValues, COLLECTIONS, defaultValues, type CollectionDef, type Values } from "@/lib/admin-data/defs";
import { blockSize, moveBlock, stepBlock } from "@/lib/menu-order";

const KEY = "0a1b2c3d4e5f";
const portal = (path: string) => ({ kind: "portal", path });
const header = (v: Values) => cleanValues(headerSettings, v);

test("an image's address and Sanity id convert both ways", () => {
  const url = "https://cdn.sanity.io/images/abc123/production/0123456789abcdef-200x80.png";
  const id = "image-0123456789abcdef-200x80-png";
  assert.equal(assetIdFromUrl(url), id);
  assert.equal(assetIdFromUrl(`${url}?w=300`), id);
  assert.equal(urlFromAssetId(id, "abc123", "production"), url);
  assert.equal(assetIdFromUrl("https://example.com/images/a/b/c-1x1.png"), null);
  assert.equal(urlFromAssetId("file-abc-pdf", "a", "b"), null);
});

test("links only go to safe places", () => {
  assert.deepEqual(cleanLink(portal("/orders"))[0], { _type: "menuLink", kind: "portal", path: "/orders" });
  assert.equal(cleanLink(portal("/admin"))[0], null);
  for (const url of ["javascript:alert(1)", "//evil.example", "http://a.example"]) assert.ok(cleanLink({ kind: "url", url })[1], url);
  assert.deepEqual(cleanLink({ kind: "page", page: { _ref: "abc" } })[0], { _type: "menuLink", kind: "page", page: { _type: "reference", _ref: "abc" } });
  assert.deepEqual(cleanLink({ kind: "url", url: " " }), [null]);
});

test("a menu item needs a link unless it opens a dropdown", () => {
  const child = { _key: KEY, label: "Orders", nested: true, link: portal("/orders") };
  const ok = header({ menu: [{ label: "Shop", link: null }, child] });
  assert.deepEqual(ok.errors, {});
  const saved = ok.values.menu as Values[];
  assert.equal(saved[1]!._key, KEY);
  assert.match(String(saved[0]!._key), /^[0-9a-f]{12}$/);
  assert.equal(saved[0]!._type, "menuItem");
  assert.match(header({ menu: [{ label: "Shop", link: null }] }).errors.menu!, /pick where it links/);
  assert.ok(header({ menu: [child] }).errors.menu);
  assert.ok(header({ menu: Array.from({ length: 11 }, (_, i) => ({ label: `L${i}`, link: portal("/cart") })) }).errors.menu);
});

test("header sections are checked, and keep their key", () => {
  const base = { _type: "announcementSection", _key: KEY, enabled: true, message: "Hi", color: "accent", position: "above" };
  const good = header({ sections: [base, { _type: "nonsense" }] });
  assert.deepEqual(good.errors, {});
  assert.equal((good.values.sections as Values[]).length, 1);
  assert.equal((good.values.sections as Values[])[0]!._key, KEY);
  assert.ok(header({ sections: [{ ...base, message: "" }] }).errors.sections);
  assert.ok(header({ sections: [{ ...base, startsAt: "2026-02-01T00:00:00Z", endsAt: "2026-01-01T00:00:00Z" }] }).errors.sections);
});

test("page text keeps what the editor makes and refuses what it can't save", () => {
  const block = (children: Values[], extra: Values = {}) => ({ _type: "block", _key: KEY, style: "h2", children, markDefs: [], ...extra });
  const span = (text: string, marks: string[] = []) => ({ _type: "span", _key: "s1", text, marks });
  const [body, error] = cleanBody([block([span("Hi", ["strong", "m1", "gone"])], { markDefs: [{ _type: "link", _key: "m1", href: "https://a.example" }] })]);
  assert.equal(error, undefined);
  assert.deepEqual((body as { children: { marks: string[] }[] }[])[0]!.children[0]!.marks, ["strong", "m1"]);
  assert.ok(cleanBody([block([span("x")], { markDefs: [{ _type: "link", _key: "m1", href: "javascript:alert(1)" }] })])[1]);
  const colored = (color: unknown) => cleanBody([block([span("Hi", ["c1"])], { markDefs: [{ _type: "textColor", _key: "c1", color }] })]);
  assert.equal(colored("#C62828")[1], undefined);
  assert.deepEqual((colored("#C62828")[0] as Values[])[0]!.markDefs, [{ _type: "textColor", _key: "c1", color: "#C62828" }]);
  for (const bad of ["red", "#fff", "#c62828;background:url(x)", undefined]) assert.ok(colored(bad)[1], String(bad));
  assert.ok(cleanBody([{ _type: "image", _key: "i" }])[1]);
  assert.deepEqual((cleanBody([block([span("a")], { listItem: "bullet" })])[0] as Values[])[0]!.level, 1);
});

test("links to categories, pages and custom addresses survive the picker", () => {
  const pages = [{ id: "p1", title: "FAQ", slug: "faq" }];
  assert.equal(categoryOf(categoryHref("ammo & more")), "ammo & more");
  for (const other of ["/inventory", "/inventory?cat=a,b", "/inventory?cat=a&sale=1", "/inventory?cat=%E0%A4%A", null]) assert.equal(categoryOf(other), null, String(other));
  // The header keeps a category as an address, which the portal already accepts.
  assert.deepEqual(cleanLink({ kind: "url", url: categoryHref("ammo") }), [{ _type: "menuLink", kind: "url", url: "/inventory?cat=ammo" }]);
  for (const [href, kind] of [["/orders", "portal"], ["/p/faq", "page"], ["/p/gone", "url"], ["/inventory?cat=ammo", "url"], ["mailto:a@example.com", "url"]] as const) {
    const link = hrefToLink(href, pages);
    assert.equal(link?.kind, kind);
    assert.equal(linkToHref(link, pages), href);
  }
  assert.equal(linkToHref(hrefToLink("", pages), pages), "");
});

test("page addresses", () => {
  assert.equal(slugify("  Terms & Conditions — Café's  "), "terms-conditions-cafes");
  assert.ok(cleanValues(page, { title: "A", slug: "a/b" }).errors.slug);
  assert.deepEqual(cleanValues(page, { title: "A", slug: "Shipping-Policy" }).errors, {});
});

test("every content form accepts its own defaults, apart from what's required", () => {
  const required: Record<string, string[]> = { announcement: ["title"], brand: ["name", "storeKey"], page: ["title", "slug"], post: ["title", "slug"] };
  for (const key of ["announcement", "brand", "page", "post", "siteSettings", "themeSettings", "headerSettings", "footerSettings"] as const) {
    const def: CollectionDef = COLLECTIONS[key];
    assert.deepEqual(Object.keys(cleanValues(def, defaultValues(def)).errors), required[key] ?? [], key);
  }
});

const menu = ["A", ">a1", ">a2", "B", "C", ">c1"].map((s) => ({ label: s.replace(">", ""), nested: s.startsWith(">") }));
const show = (rows: { label: string; nested: boolean }[]) => rows.map((r) => (r.nested ? ">" : "") + r.label).join(" ");

test("top-level menu items move with their dropdown", () => {
  assert.equal(blockSize(menu, 0), 3);
  assert.equal(show(stepBlock(menu, 0, 1)), "B A >a1 >a2 C >c1");
  assert.equal(show(stepBlock(menu, 4, -1)), "A >a1 >a2 C >c1 B");
  assert.equal(show(stepBlock(menu, 3, -1)), "B A >a1 >a2 C >c1");
  // Dropped inside another dropdown: lands after it.
  assert.equal(show(moveBlock(menu, 3, 1)), show(menu));
  assert.equal(show(moveBlock(menu, 4, 1)), "A >a1 >a2 C >c1 B");
  assert.equal(stepBlock(menu, 0, -1), menu);
  assert.equal(stepBlock(menu, 4, 1), menu);
});

test("dropdown items move one row at a time, between dropdowns too", () => {
  assert.equal(show(stepBlock(menu, 1, 1)), "A >a2 >a1 B C >c1");
  assert.equal(show(stepBlock(menu, 2, 1)), "A >a1 B >a2 C >c1");
  assert.equal(show(stepBlock(menu, 5, -1)), "A >a1 >a2 B >c1 C");
  assert.equal(stepBlock(menu, 1, -1), menu);
  assert.equal(stepBlock(menu, 5, 1), menu);
  assert.equal(show(moveBlock(menu, 5, 0)), "c1 A >a1 >a2 B C");
});
