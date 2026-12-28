import Link from "next/link";
import { and, count, eq, gt } from "drizzle-orm";
import { accessRequests, db, emailLog, orders, type User } from "@/lib/db";
import { allBrands, can, roleLabel, type Capability } from "@/lib/auth/roles";
import { logout } from "@/app/(site)/(auth)/actions";
import { AdminBarPurge } from "./admin-bar-purge";
import { HideOnPaths, ShowOnPaths } from "./hide-on-paths";
import { ThemeToggle } from "./theme";

const ADMIN = ["/admin"];

/** Things the "+ New" menu can create: in the portal's own admin pages, or in Studio (a new tab). */
const NEW_ITEMS: { label: string; href: string; icon: string }[] = [
  { label: "Dealer price", href: "/admin/product-settings/new", icon: "icon-[lucide--tag]" },
  { label: "Page", href: "/studio/intent/create/type=page/", icon: "icon-[lucide--file-text]" },
  { label: "Announcement", href: "/studio/intent/create/type=announcement/", icon: "icon-[lucide--megaphone]" },
  { label: "Promotion", href: "/admin/promotions/new", icon: "icon-[lucide--sparkles]" },
  { label: "Discount code", href: "/admin/discount-codes/new", icon: "icon-[lucide--ticket-percent]" },
];

/** Badge counts. Never break the page over them. */
async function counts(user: User) {
  const pending = can(user, "requests.manage")
    ? db()
        .select({ n: count() })
        .from(accessRequests)
        .where(and(eq(accessRequests.status, "pending"), allBrands(user) ? undefined : eq(accessRequests.brandSlug, user.brandSlug ?? "__none__")))
        .then(([r]) => r?.n ?? 0)
        .catch(() => 0)
    : 0;
  const failed = can(user, "emails.view")
    ? db()
        .select({ n: count() })
        .from(emailLog)
        .where(and(eq(emailLog.status, "failed"), gt(emailLog.createdAt, new Date(Date.now() - 7 * 864e5))))
        .then(([r]) => r?.n ?? 0)
        .catch(() => 0)
    : 0;
  const approve = can(user, "orders.approve")
    ? db()
        .select({ n: count() })
        .from(orders)
        .where(eq(orders.status, "pending_approval"))
        .then(([r]) => r?.n ?? 0)
        .catch(() => 0)
    : 0;
  const [requests, emails, approvals] = await Promise.all([pending, failed, approve]);
  return { requests, emails, approvals };
}

/**
 * A slim dark toolbar across the top of every portal page for admins, like WordPress's admin
 * bar: shortcuts to each admin area their role allows (src/lib/auth/roles.ts), live counts,
 * "+ New", Purge cache, and a maintenance-mode warning.
 */
export async function AdminBar({ user, maintenance, portalName }: { user: User; maintenance: boolean; portalName: string }) {
  const { requests, emails, approvals } = await counts(user);
  const links: { href: string; label: string; icon: string; cap: Capability; badge?: number; tone?: string }[] = [
    // Pending access requests show as a badge here and open Dealers & admins → Access requests.
    { href: requests ? "/admin/dealers?tab=requests" : "/admin/dealers", label: "Dealers", icon: "icon-[lucide--users]", cap: "dealers.view", badge: requests, tone: "bg-accent" },
    // Orders waiting for approval show as a badge here and open Orders → Approvals.
    { href: approvals ? "/admin/orders?tab=approvals" : "/admin/orders", label: "Orders", icon: "icon-[lucide--receipt-text]", cap: "orders.view", badge: approvals, tone: "bg-accent" },
    { href: "/admin/products", label: "Products", icon: "icon-[lucide--package-check]", cap: "catalog.manage" },
    { href: "/admin/settings/payments", label: "Payments", icon: "icon-[lucide--credit-card]", cap: "payments.view" },
    { href: "/admin/settings/sync", label: "Store sync", icon: "icon-[lucide--refresh-cw]", cap: "stores.sync" },
    { href: "/admin/settings/emails", label: "Emails", icon: "icon-[lucide--mail]", cap: "emails.view", badge: emails, tone: "bg-red-600" },
  ];
  const item = "flex h-full items-center gap-1.5 px-2.5 text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:outline-none";
  const icon = "h-3.5 w-3.5 shrink-0";

  return (
    <div role="navigation" aria-label="Admin bar" className="relative z-50 h-8 bg-[#16181d] text-xs text-white [body:has([data-admin-shell])_&]:sticky [body:has([data-admin-shell])_&]:top-0">
      <div className="flex h-full items-stretch">
        {/* Dashboard */}
        <HideOnPaths paths={ADMIN}>
          <Link href="/admin" className={`${item} font-semibold text-white`} title="Admin dashboard">
            <span className={`icon-[lucide--gauge] ${icon} text-accent-light`} aria-hidden="true" />
            <span className="hidden md:inline">{portalName}</span>
          </Link>
        </HideOnPaths>
        <ShowOnPaths paths={ADMIN}>
          <Link href="/" className={`${item} font-semibold text-white`} title="Go to the dealer portal">
            <span className={`icon-[lucide--house] ${icon} text-accent-light`} aria-hidden="true" />
            <span>Visit portal</span>
          </Link>
        </ShowOnPaths>

        {/* Admin areas this role can use. In the admin area itself, the menu at the left has them. */}
        <HideOnPaths paths={ADMIN}>
          <div className="flex items-stretch overflow-x-auto">
            {links
              .filter((l) => can(user, l.cap))
              .map((l) => (
                <Link key={l.href} href={l.href} className={item} title={l.label}>
                  <span className={`${l.icon} ${icon}`} aria-hidden="true" />
                  <span className="hidden lg:inline">{l.label}</span>
                  {!!l.badge && (
                    <span className={`rounded-full ${l.tone} px-1.5 text-[10px] font-bold leading-4 text-white`} aria-label={`${l.badge} need attention`}>
                      {l.badge > 99 ? "99+" : l.badge}
                    </span>
                  )}
                </Link>
              ))}
          </div>
        </HideOnPaths>

        {/* + New: opens on hover or keyboard focus */}
        {can(user, "content.edit") && (
          <div className="group relative">
            <button type="button" className={item} aria-haspopup="menu">
              <span className={`icon-[lucide--plus] ${icon}`} aria-hidden="true" /> <span className="hidden sm:inline">New</span>
            </button>
            <div className="invisible absolute left-0 top-full min-w-44 bg-[#2c3038] py-1 opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
              <div role="menu">
                {NEW_ITEMS.map((n) => (
                  <a key={n.href} role="menuitem" href={n.href} target={n.href.startsWith("/studio") ? "_blank" : undefined} className="flex items-center gap-2 px-3 py-1.5 text-white/80 hover:bg-accent hover:text-white focus:bg-accent focus:outline-none">
                    <span className={`${n.icon} ${icon}`} aria-hidden="true" /> {n.label}
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}

        {can(user, "content.edit") && (
          <a href="/studio" target="_blank" className={item} title="Edit content in Sanity Studio (opens in a new tab)">
            <span className={`icon-[lucide--pencil-ruler] ${icon}`} aria-hidden="true" /> <span className="hidden sm:inline">Studio</span>
          </a>
        )}

        {can(user, "cache.purge") && <AdminBarPurge className={item} iconClass={icon} />}

        {/* Right side */}
        <div className="ml-auto flex items-stretch">
          {maintenance && (
            <Link href="/admin/settings/site" className="flex items-center gap-1.5 bg-amber-500 px-2.5 font-semibold text-ink hover:bg-amber-400" title="Dealers see a maintenance notice. Turn it off in Settings → Site & maintenance.">
              <span className={`icon-[lucide--wrench] ${icon}`} aria-hidden="true" /> <span className="hidden sm:inline">Maintenance mode on</span>
            </Link>
          )}
          <div className="group relative">
            <Link href="/account" className={item} title="Your account">
              <span className="hidden sm:inline">
                Hi, <span className="font-semibold text-white">{user.name.split(/\s+/)[0]}</span>
              </span>
              <span className="rounded bg-white/10 px-1.5 py-px text-[10px] uppercase tracking-wide text-white/70">{roleLabel(user.role)}</span>
            </Link>
            {/* The admin area has no portal header, so signing out and the theme are here too. */}
            <div className="invisible absolute right-0 top-full w-60 border border-line bg-surface py-1 text-sm text-fg opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
              <Link href="/account" className="block px-4 py-2 hover:bg-panel">Your account</Link>
              <ThemeToggle />
              <form action={logout}><button className="w-full px-4 py-2 text-left hover:bg-panel">Sign out</button></form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
