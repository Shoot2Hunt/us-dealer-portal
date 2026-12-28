import { can, type Capability } from "@/lib/auth/roles";

/**
 * The admin sidebar, laid out like WordPress's: a few top-level items, each with its own
 * submenu. Plain data and pure functions; the counts come from src/lib/admin-dashboard.ts.
 */

type Role = { role: string };
export type AdminMenuLink = { title: string; href: string; badge?: number; badgeLabel?: string };
export type AdminMenuItem = AdminMenuLink & { icon: string; children: AdminMenuLink[] };
export type AdminMenuCounts = { needAttention: number; toApprove: number; pending: number; newProducts: number; newMessages: number; failedEmails: number; storesNeedingLook: number };

type Entry = Omit<AdminMenuLink, "badge"> & { cap: Capability; badge?: number };

/** Settings pages, in order, and who may open each. /admin/settings opens the first one allowed. */
export const SETTINGS_PAGES: { href: string; title: string; cap: Capability }[] = [
  { href: "/admin/settings/general", title: "General", cap: "content.edit" },
  { href: "/admin/settings/payment-options", title: "Payment options", cap: "settings.manage" },
  { href: "/admin/settings/payments", title: "Payment accounts", cap: "payments.view" },
  { href: "/admin/settings/catalog", title: "Catalog", cap: "settings.manage" },
  { href: "/admin/settings/security", title: "Security", cap: "settings.manage" },
  { href: "/admin/settings/site", title: "Site & maintenance", cap: "settings.manage" },
  { href: "/admin/settings/sync", title: "Store sync", cap: "stores.sync" },
  { href: "/admin/settings/emails", title: "Email log", cap: "emails.view" },
  { href: "/admin/settings/errors", title: "Error log", cap: "logs.view" },
  { href: "/admin/settings/access", title: "Access log", cap: "logs.view" },
];

/** Everything this role may open. A group's own link and badge come from the pages left in it. */
export function adminMenu(user: Role, n: AdminMenuCounts): AdminMenuItem[] {
  const groups: { title: string; icon: string; pages: Entry[] }[] = [
    { title: "Analytics", icon: "icon-[lucide--chart-column]", pages: [{ title: "Analytics", href: "/admin/analytics", cap: "orders.view" }] },
    {
      title: "Orders",
      icon: "icon-[lucide--receipt-text]",
      pages: [
        { title: "All orders", href: "/admin/orders", cap: "orders.view", badge: n.needAttention, badgeLabel: "need attention" },
        { title: "Approvals", href: "/admin/orders?tab=approvals", cap: "orders.approve", badge: n.toApprove, badgeLabel: "to approve" },
      ],
    },
    {
      title: "Products",
      icon: "icon-[lucide--package-check]",
      pages: [
        { title: "Dealer catalog", href: "/admin/products", cap: "catalog.manage", badge: n.newProducts, badgeLabel: "new to review" },
        { title: "Prices & visibility", href: "/admin/product-settings", cap: "content.edit" },
        { title: "Brands", href: "/admin/brands", cap: "content.edit" },
        { title: "Brand rules", href: "/admin/brand-rules", cap: "content.edit" },
      ],
    },
    {
      title: "Marketing",
      icon: "icon-[lucide--badge-percent]",
      pages: [
        { title: "Promotions", href: "/admin/promotions", cap: "content.edit" },
        { title: "Discount codes", href: "/admin/discount-codes", cap: "content.edit" },
        { title: "Email dealers", href: "/admin/email-dealers", cap: "dealers.email" },
      ],
    },
    { title: "Blog", icon: "icon-[lucide--newspaper]", pages: [{ title: "Blog", href: "/admin/blog", cap: "content.edit" }] },
    {
      title: "Pages",
      icon: "icon-[lucide--file-text]",
      pages: [
        { title: "All pages", href: "/admin/pages", cap: "content.edit" },
        { title: "Announcements", href: "/admin/announcements", cap: "content.edit" },
      ],
    },
    { title: "Media", icon: "icon-[lucide--image]", pages: [{ title: "Media", href: "/admin/media", cap: "content.edit" }] },
    {
      title: "Appearance",
      icon: "icon-[lucide--paintbrush]",
      pages: [
        { title: "Theme", href: "/admin/appearance/theme", cap: "content.edit" },
        { title: "Menu", href: "/admin/appearance/menu", cap: "content.edit" },
      ],
    },
    { title: "Messages", icon: "icon-[lucide--inbox]", pages: [{ title: "Messages", href: "/admin/messages", cap: "content.edit", badge: n.newMessages, badgeLabel: "new" }] },
    {
      title: "Users",
      icon: "icon-[lucide--users]",
      pages: [
        { title: "Dealers", href: "/admin/dealers", cap: "dealers.view" },
        { title: "Access requests", href: "/admin/dealers?tab=requests", cap: "requests.manage", badge: n.pending, badgeLabel: "waiting" },
        { title: "Dealer tiers", href: "/admin/dealers?tab=tiers", cap: "tiers.manage" },
        { title: "Admins", href: "/admin/dealers?tab=admins", cap: "dealers.view" },
      ],
    },
    {
      title: "Settings",
      icon: "icon-[lucide--settings]",
      pages: SETTINGS_PAGES.map((p) => ({
        ...p,
        ...(p.href.endsWith("/sync") ? { badge: n.storesNeedingLook, badgeLabel: "need a look" } : p.href.endsWith("/emails") ? { badge: n.failedEmails, badgeLabel: "failed" } : {}),
      })),
    },
    { title: "Trash", icon: "icon-[lucide--trash-2]", pages: [{ title: "Trash", href: "/admin/trash", cap: "content.edit" }] },
  ];
  const items = groups.flatMap(({ title, icon, pages }) => {
    const mine = pages.filter((p) => can(user, p.cap)).map(({ title, href, badge, badgeLabel }) => ({ title, href, badge, badgeLabel }));
    if (!mine.length) return [];
    return [{ title, icon, href: mine[0]!.href, badge: mine.reduce((sum, p) => sum + (p.badge ?? 0), 0), badgeLabel: "need attention", children: mine.length > 1 ? mine : [] }];
  });
  return [{ title: "Dashboard", icon: "icon-[lucide--gauge]", href: "/admin", children: [] }, ...items];
}

/**
 * Which menu link the current page belongs to: the most specific one. Pages under a link count
 * as part of it (/admin/orders/12 → All orders), and a link with a query (?tab=approvals) beats
 * the same page without one.
 */
export function currentHref(items: AdminMenuItem[], pathname: string, params: URLSearchParams): string | null {
  let best: { href: string; score: number } | null = null;
  for (const { href } of items.flatMap((i) => [i, ...i.children])) {
    const [path = "", query = ""] = href.split("?");
    if (pathname !== path && (path === "/admin" || !pathname.startsWith(`${path}/`))) continue;
    const wanted = [...new URLSearchParams(query)];
    if (!wanted.every(([k, v]) => params.get(k) === v)) continue;
    const score = path.length * 10 + wanted.length;
    if (!best || score > best.score) best = { href, score };
  }
  return best?.href ?? null;
}
