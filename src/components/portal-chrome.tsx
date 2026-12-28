import Link from "next/link";
import { isAdmin, isRememberedSession, twoFactorEnabled } from "@/lib/auth/session";
import type { User } from "@/lib/db";
import { getHeaderSettings, getNavPages, getSiteSettings, type NavLink as NavItem } from "@/sanity/content";
import { getPluginSettings } from "@/lib/portal-data";
import { CartProvider } from "@/components/cart";
import { Toaster } from "@/components/toaster";
import { CartDrawer } from "@/components/cart-drawer";
import { CartLink } from "@/components/cart-link";
import { HeaderSearch } from "@/components/header-search";
import { NavLink } from "@/components/nav-link";
import { HideOnPaths } from "@/components/hide-on-paths";
import { PageTransition } from "@/components/page-transition";
import { IdleTimer } from "@/components/idle-timer";
import { IDLE_MINUTES } from "@/lib/auth/token";
import { SiteFooter } from "@/components/site-footer";
import { BrandLogos } from "@/components/brand-logos";
import { BRANDING } from "@/lib/branding";
import { UserMenu } from "@/components/user-menu";
import { AdminBar } from "@/components/admin-bar";
import { AnnouncementBars, HeaderSections } from "@/components/header-sections";
import { getAnnouncements, hasPosts } from "@/sanity/content";
import { getInvoices } from "@/lib/invoices";

const DEFAULT_LINKS: NavItem[] = [
  { label: "Inventory", href: "/inventory", icon: "boxes" },
  { label: "Orders", href: "/orders", icon: "receipt" },
  { label: "Promotions", href: "/promotions", icon: "percent" },
];
/** In the built-in menu once there's something to read. A menu made in Admin → Appearance → Menu has its own. */
const BLOG_LINK: NavItem = { label: "Blog", href: "/blog", icon: "file" };
const BILLING_LINK: NavItem = { label: "Billing", href: "/billing", icon: "wallet" };

const HEADER_STYLE = {
  gradient: "border-accent bg-linear-to-r from-ink via-ink-soft to-header-end",
  solid: "border-accent bg-[color-mix(in_oklab,var(--color-ink)_60%,black)]",
  accent: "border-accent-dark bg-accent",
} as const;
const isExternal = (href: string) => /^https?:\/\//.test(href);

function HeaderLink({ link }: { link: NavItem }) {
  if (link.children?.length) return <HeaderDropdown link={link} />;
  const content = <>{link.label}</>;
  if (isExternal(link.href)) {
    return (
      <a href={link.href} target="_blank" rel="noopener noreferrer" className="nav-link">
        {content}
        <span className="icon-[lucide--arrow-up-right] h-3 w-3 opacity-60" aria-hidden="true" />
      </a>
    );
  }
  if (!link.href.startsWith("/")) return <a href={link.href} className="nav-link">{content}</a>;
  return <NavLink href={link.href}>{content}</NavLink>;
}

/**
 * A menu item with dropdown links (Studio → Header → Menu). Hover, or Tab to focus, opens it.
 * Pure CSS like the user menu, so it works before JS loads.
 */
function HeaderDropdown({ link }: { link: NavItem }) {
  const trigger = (
    <>
      {link.label}
      <span className="icon-[lucide--chevron-down] h-3.5 w-3.5 opacity-60 transition-transform duration-200 group-focus-within:rotate-180 group-hover:rotate-180" aria-hidden="true" />
    </>
  );
  const item = "flex flex-col px-4 py-2 transition-colors hover:bg-accent-soft hover:text-accent-dark focus:bg-accent-soft focus:outline-none";
  return (
    <div className="group relative">
      {link.href ? (
        isExternal(link.href) ? (
          <a href={link.href} target="_blank" rel="noopener noreferrer" className="nav-link" aria-haspopup="menu">{trigger}</a>
        ) : (
          <NavLink href={link.href}>{trigger}</NavLink>
        )
      ) : (
        <button type="button" className="nav-link" aria-haspopup="menu">{trigger}</button>
      )}
      {/* pt-2 bridges the gap so the menu doesn't close as the pointer moves onto it */}
      <div className="invisible absolute left-0 top-full z-50 min-w-56 origin-top-left translate-y-1 scale-95 pt-2 text-fg opacity-0 transition duration-150 ease-out group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:scale-100 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100">
        <div role="menu" className="overflow-hidden rounded-lg border border-line bg-surface py-1 text-sm shadow-lg">
          {link.children!.map((c) => {
            const body = (
              <>
                <span className="inline-flex items-center gap-1 font-medium">
                  {c.label}
                  {isExternal(c.href) && <span className="icon-[lucide--arrow-up-right] h-3 w-3 opacity-60" aria-hidden="true" />}
                </span>
                {c.description && <span className="text-xs text-muted">{c.description}</span>}
              </>
            );
            return isExternal(c.href) ? (
              <a key={`${c.href}-${c.label}`} href={c.href} target="_blank" rel="noopener noreferrer" role="menuitem" className={item}>{body}</a>
            ) : c.href.startsWith("/") ? (
              <Link key={`${c.href}-${c.label}`} href={c.href} role="menuitem" className={item}>{body}</Link>
            ) : (
              <a key={`${c.href}-${c.label}`} href={c.href} role="menuitem" className={item}>{body}</a>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const ADMIN = ["/admin"];

/**
 * The signed-in portal around a page: header with the Studio-managed menu and sections, cart,
 * account menu and footer. Used by the portal layout, and by pages outside it
 * (like Contact us) when someone is signed in.
 *
 * `keepContentInMaintenance`: show the page even while maintenance mode hides the portal from
 * dealers (the contact form should still work then).
 */
export async function PortalChrome({ user, children, keepContentInMaintenance = false }: { user: User; children: React.ReactNode; keepContentInMaintenance?: boolean }) {
  const [s, pages, header, plugins, billing, announcements, remembered, blog] = await Promise.all([
    getSiteSettings(), getNavPages(), getHeaderSettings(), getPluginSettings(),
    getInvoices(user.id).catch(() => null), getAnnouncements(), isRememberedSession(), hasPosts(),
  ]);
  const admin = isAdmin(user);
  const maintenance = plugins.maintenance;
  const blocked = maintenance.enabled && !admin;
  // Billing is always in the menu for dealers, even with custom header links.
  const baseLinks = header.links.length ? header.links : blog ? [...DEFAULT_LINKS, BLOG_LINK] : DEFAULT_LINKS;
  const showBilling = !admin && !baseLinks.some((l) => l.href === BILLING_LINK.href);
  const links = [
    ...baseLinks,
    ...(showBilling ? [BILLING_LINK] : []),
    ...(header.showPages ? pages.map((p) => ({ label: p.title, href: `/p/${p.slug}` })) : []),
    ...(header.showContact ? [{ label: "Contact", href: "/contact", icon: "mail" }] : []),
  ];

  const sectionProps = { sections: blocked ? [] : header.sections, fallbackPhone: s.supportPhone, fallbackEmail: s.supportEmail };

  return (
    <CartProvider userId={user.id}>
      {/* WordPress-style admin bar: admins only, above everything. */}
      {admin && <AdminBar user={user} maintenance={maintenance.enabled} portalName={s.portalName ?? "Dealer Portal"} />}
      {/* Studio → Content → Announcements, on every page at the very top. */}
      {/* The admin area is its own full-width screen, without the dealer header and footer. */}
      <HideOnPaths paths={ADMIN}>
        {!blocked && <AnnouncementBars announcements={announcements} />}
        <HeaderSections {...sectionProps} position="above" />
        <header
          style={{ viewTransitionName: "site-header" }}
          className={`${header.sticky ? "sticky top-0" : "relative"} z-40 border-b-2 ${HEADER_STYLE[header.style]} text-white shadow-md shadow-ink/10`}
        >
          {/* Wider than the page content. Wide screens: logo left, menu centered, brand logos + icons right. */}
          <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-4 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:px-6">
              <Link href="/" className="group flex items-center gap-2.5 justify-self-start font-display text-lg font-bold tracking-tight">
                {header.showLogo && !s.logoUrl ? (
                  // The brand's wordmark (src/lib/branding.ts) stands in for the name, unless Studio has a logo uploaded.
                  <span className="flex flex-col items-center gap-1.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={BRANDING.wordmark}
                      alt={s.portalName ?? BRANDING.portalName}
                      width={300}
                      height={65}
                      className="h-9 w-auto transition-transform duration-300 group-hover:scale-105"
                    />
                    <span className="transition-colors group-hover:text-white block text-center font-nav text-[10px] font-bold uppercase leading-none tracking-[0.35em] text-white/70">Dealer Portal</span>
                  </span>
                ) : (
                  <>
                    {header.showLogo && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={s.logoUrl} alt="" className="h-9 rounded-md bg-white px-1.5 py-1 transition-transform duration-300 group-hover:scale-105" />
                      
                    )}
                    <span className="transition-colors group-hover:text-accent-light">{s.portalName ?? "Dealer Portal"}</span>
               
                  </>
                )}
              </Link>
              {/* Own row below the logo + icons on small screens. */}
              <nav aria-label="Main" className="order-last flex w-full flex-wrap items-center justify-center gap-x-10 gap-y-2 lg:order-none lg:w-auto">

                {!blocked &&
                  links.map((l) =>
                    l.href === BILLING_LINK.href && billing && billing.pastDue > 0 ? (
                      <span key="billing" className="relative inline-flex items-center">
                        <HeaderLink link={l} />
                        <span
                          className="ml-1.5 animate-pop-in rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white"
                          title={`${billing.pastDue.toFixed(2)} past due`}
                        >
                          Past due
                        </span>
                      </span>
                    ) : (
                      <HeaderLink key={`${l.href}-${l.label}`} link={l} />
                    ),
                  )}
              </nav>
            <div className="flex items-center justify-end gap-2 text-sm lg:col-start-3">
              {/* The brands' logos, linking to their sites (multi-brand portals only). */}
              <BrandLogos className="mr-4" />
              {!blocked && <HeaderSearch />}
              <UserMenu user={user} twoFactorOn={twoFactorEnabled(user)} />
              {!blocked && <CartLink />}
            </div>
          </div>
        </header>
        <HeaderSections {...sectionProps} position="below" />
      </HideOnPaths>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 has-[[data-wide-page]]:max-w-screen-2xl has-[[data-wide-page]]:lg:px-6 has-[[data-admin-shell]]:max-w-none has-[[data-admin-shell]]:p-0">
        {blocked && !keepContentInMaintenance ? <MaintenanceNotice {...maintenance} /> : <PageTransition>{children}</PageTransition>}
      </main>
      <HideOnPaths paths={ADMIN}><SiteFooter /></HideOnPaths>
      {!blocked && <CartDrawer />}
      <Toaster />
      {!remembered && <IdleTimer idleMinutes={IDLE_MINUTES} />}
    </CartProvider>
  );
}

function MaintenanceNotice({ title, message, until }: { title: string; message: string; until?: string }) {
  const back = until ? new Date(until) : null;
  return (
    <div className="mx-auto flex max-w-lg animate-fade-up flex-col items-center py-16 text-center">
      <span className="flex h-20 w-20 items-center justify-center rounded-full bg-accent-soft text-accent">
        <span className="icon-[lucide--wrench] h-10 w-10 animate-pulse" aria-hidden="true" />
      </span>
      <h1 className="mt-6 text-3xl font-bold">{title}</h1>
      <p className="mt-3 whitespace-pre-line text-muted">{message}</p>
      {back && !Number.isNaN(back.getTime()) && (
        <p className="mt-4 rounded-full bg-panel px-4 py-1.5 text-sm">
          Expected back {back.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
        </p>
      )}
    </div>
  );
}
