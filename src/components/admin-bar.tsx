import Link from "next/link";
import { and, count, eq, gt } from "drizzle-orm";
import { accessRequests, db, emailLog, orders, type User } from "@/lib/db";
import { allBrands, can, roleLabel, type Capability } from "@/lib/auth/roles";
import { AdminBarPurge } from "./admin-bar-purge";

/** Things the "+ New" menu can create in Studio. */
const NEW_ITEMS: { label: string; href: string; icon: string }[] = [
  { label: "Page", href: "/studio/intent/create/type=page/", icon: "icon-[lucide--file-text]" },
  { label: "Announcement", href: "/studio/intent/create/type=announcement/", icon: "icon-[lucide--megaphone]" },
  // Promotions and codes are kept in Postgres: open a blank one in its Studio list.
  { label: "Promotion", href: "/studio/structure/promotion;new", icon: "icon-[lucide--sparkles]" },
  { label: "Discount code", href: "/studio/structure/discountCode;new", icon: "icon-[lucide--ticket-percent]" },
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
 * "+ New" content in Studio, Purge cache, and a maintenance-mode warning.
 */
export async function AdminBar({ user, maintenance, portalName }: { user: User; maintenance: boolean; portalName: string }) {
  const { requests, emails, approvals } = await counts(user);
  const links: { href: string; label: string; icon: string; cap: Capability; badge?: number; tone?: string }[] = [
    { href: "/admin/approvals", label: "Approvals", icon: "icon-[lucide--clipboard-check]", cap: "orders.approve", badge: approvals, tone: "bg-accent" },
    { href: "/admin/requests", label: "Access requests", icon: "icon-[lucide--user-plus]", cap: "requests.manage", badge: requests, tone: "bg-accent" },
    { href: "/admin/dealers", label: "Dealers", icon: "icon-[lucide--users]", cap: "dealers.view" },
    { href: "/admin/orders", label: "Orders", icon: "icon-[lucide--receipt-text]", cap: "orders.view" },
    { href: "/admin/products", label: "Products", icon: "icon-[lucide--package-check]", cap: "catalog.manage" },
    { href: "/admin/tiers", label: "Dealer tiers", icon: "icon-[lucide--award]", cap: "tiers.manage" },
    { href: "/admin/payments", label: "Payments", icon: "icon-[lucide--credit-card]", cap: "payments.view" },
    { href: "/admin/sync", label: "Store sync", icon: "icon-[lucide--refresh-cw]", cap: "stores.sync" },
    { href: "/admin/emails", label: "Emails", icon: "icon-[lucide--mail]", cap: "emails.view", badge: emails, tone: "bg-red-600" },
  ];
  const item = "flex h-full items-center gap-1.5 px-2.5 text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:outline-none";
  const icon = "h-3.5 w-3.5 shrink-0";

  return (
    <div role="navigation" aria-label="Admin bar" className="relative z-50 h-8 bg-[#16181d] text-xs text-white">
      <div className="flex h-full items-stretch">
        {/* Dashboard */}
        <Link href="/admin" className={`${item} font-semibold text-white`} title="Admin home">
          <span className={`icon-[lucide--gauge] ${icon} text-accent-light`} aria-hidden="true" />
          <span className="hidden md:inline">{portalName}</span>
        </Link>

        {/* Admin areas this role can use */}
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

        {/* + New (in Studio): opens on hover or keyboard focus */}
        {can(user, "content.edit") && (
          <div className="group relative">
            <button type="button" className={item} aria-haspopup="menu">
              <span className={`icon-[lucide--plus] ${icon}`} aria-hidden="true" /> <span className="hidden sm:inline">New</span>
            </button>
            <div className="invisible absolute left-0 top-full min-w-44 bg-[#2c3038] py-1 opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
              <div role="menu">
                {NEW_ITEMS.map((n) => (
                  <a key={n.href} role="menuitem" href={n.href} target="_blank" className="flex items-center gap-2 px-3 py-1.5 text-white/80 hover:bg-accent hover:text-white focus:bg-accent focus:outline-none">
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
            <a href="/studio/structure/site" target="_blank" className="flex items-center gap-1.5 bg-amber-500 px-2.5 font-semibold text-ink hover:bg-amber-400" title="Dealers see a maintenance notice. Turn it off in Studio → Site settings.">
              <span className={`icon-[lucide--wrench] ${icon}`} aria-hidden="true" /> <span className="hidden sm:inline">Maintenance mode on</span>
            </a>
          )}
          <Link href="/account" className={item} title="Your account">
            <span className="hidden sm:inline">
              Hi, <span className="font-semibold text-white">{user.name.split(/\s+/)[0]}</span>
            </span>
            <span className="rounded bg-white/10 px-1.5 py-px text-[10px] uppercase tracking-wide text-white/70">{roleLabel(user.role)}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
