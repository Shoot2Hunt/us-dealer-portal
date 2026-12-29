import { test } from "node:test";
import assert from "node:assert/strict";
import { adminMenu, currentHref, type AdminMenuCounts } from "@/lib/admin-menu";
import { COLLECTIONS, contactMessages, discountCodes } from "@/lib/admin-data/defs";
import { listHref, listPage, parseListQuery } from "@/lib/admin-data/list-view";

const none: AdminMenuCounts = { needAttention: 0, toApprove: 0, pending: 0, newProducts: 0, newMessages: 0, failedEmails: 0, storesNeedingLook: 0 };
const hrefs = (role: string) => adminMenu({ role }, none).flatMap((i) => [i.href, ...i.children.map((c) => c.href)]);

test("the menu only lists what a role may open", () => {
  const brand = hrefs("brand_admin");
  assert.ok(brand.includes("/admin/discount-codes"));
  assert.ok(brand.includes("/admin/messages"));
  assert.ok(brand.includes("/admin/pages"));
  assert.ok(brand.includes("/admin/blog"));
  assert.ok(brand.includes("/admin/appearance/menu"));
  assert.ok(brand.includes("/admin/analytics"));
  assert.deepEqual([...new Set(brand.filter((h) => h.startsWith("/admin/settings")))], ["/admin/settings/general"], "brand admins only get the general settings");
  assert.ok(hrefs("admin").includes("/admin/settings/security"));
  assert.ok(!hrefs("admin").includes("/admin/settings/errors"));
  assert.ok(hrefs("super_admin").includes("/admin/settings/errors"));
  assert.deepEqual(hrefs("dealer"), ["/admin"]);
});

test("a group's badge adds up its pages", () => {
  const orders = adminMenu({ role: "super_admin" }, { ...none, needAttention: 2, toApprove: 3 }).find((i) => i.title === "Orders");
  assert.equal(orders?.badge, 5);
});

test("the most specific menu link is current", () => {
  const menu = adminMenu({ role: "super_admin" }, none);
  const at = (path: string, q = "") => currentHref(menu, path, new URLSearchParams(q));
  assert.equal(at("/admin"), "/admin");
  assert.equal(at("/admin/orders"), "/admin/orders");
  assert.equal(at("/admin/orders", "tab=approvals"), "/admin/orders?tab=approvals");
  assert.equal(at("/admin/orders/12/edit"), "/admin/orders");
  assert.equal(at("/admin/settings/payments"), "/admin/settings/payments");
  assert.equal(at("/admin/settings/payment-options"), "/admin/settings/payment-options");
  assert.equal(at("/admin/unknown"), null);
});

test("lists filter by view and search, and count every view", () => {
  const past = "2020-01-01T00:00:00.000Z";
  const rows = [{ code: "SPRING", active: true }, { code: "OLD", active: true, endsAt: past }, { code: "SPRING-OFF", active: false }];
  const all = listPage(discountCodes, rows, { view: "", q: "spring", page: 1 });
  assert.deepEqual(all.rows.map((r) => r.code), ["SPRING", "SPRING-OFF"]);
  assert.deepEqual(all.counts.map((c) => `${c.id}:${c.n}`), [":3", "running:1", "scheduled:0", "ended:1", "off:1"]);
  assert.deepEqual(listPage(discountCodes, rows, { view: "ended", q: "", page: 1 }).rows.map((r) => r.code), ["OLD"]);
  assert.equal(listPage(discountCodes, rows, { view: "nonsense", q: "", page: 1 }).total, 3);
});

test("paging stays in range", () => {
  const rows = Array.from({ length: 45 }, (_, i) => ({ name: `P${i}`, status: "new" }));
  const last = listPage(contactMessages, rows, { view: "", q: "", page: 99 });
  assert.equal(last.page, 3);
  assert.equal(last.rows.length, 5);
  assert.equal(parseListQuery({ page: "-4" }).page, 1);
  assert.equal(parseListQuery({ page: "abc", view: ["a"] }).view, "");
});

test("list links leave out what isn't set", () => {
  assert.equal(listHref("/admin/messages", { view: "", q: "", page: 1 }), "/admin/messages");
  assert.equal(listHref("/admin/messages", { view: "new", q: "a b", page: 2 }), "/admin/messages?view=new&q=a+b&page=2");
});

test("a blog post dated later is scheduled once it's published, and a draft until then", () => {
  const later = new Date(Date.now() + 864e5).toISOString();
  const rows = [
    { id: "live", published: true, draft: false, publishedAt: null },
    { id: "later", published: true, draft: false, publishedAt: later },
    { id: "draft", published: false, draft: true, publishedAt: later },
    { id: "edited", published: true, draft: true, publishedAt: later },
  ];
  const ids = (view: string) => listPage(COLLECTIONS.post, rows, { view, q: "", page: 1 }).rows.map((r) => r.id);
  assert.deepEqual(ids("published"), ["live", "edited"]);
  assert.deepEqual(ids("scheduled"), ["later"]);
  assert.deepEqual(ids("drafts"), ["draft", "edited"]);
});

test("messages are found by their number, with or without the #", () => {
  const rows = [{ id: "a", number: 1001, name: "Pat" }, { id: "b", number: 1002, name: "Sam" }];
  const found = (q: string) => listPage(contactMessages, rows, { view: "", q, page: 1 }).rows.map((r) => r.id);
  assert.deepEqual(found("#1002"), ["b"]);
  assert.deepEqual(found("1001"), ["a"]);
  assert.deepEqual(found("#1003"), []);
});
