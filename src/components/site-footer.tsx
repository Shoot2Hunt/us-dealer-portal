import Link from "next/link";
import { getBrands, getFooterPages, getFooterSettings, getSiteSettings } from "@/sanity/content";
import { getCurrentUser } from "@/lib/auth/session";
import { LEGAL_PAGES } from "@/lib/legal";
import { BRANDING } from "@/lib/branding";
import { NewsletterForm } from "@/components/newsletter-form";
import { HideOnPaths } from "@/components/hide-on-paths";

const isExternal = (href: string) => /^https?:\/\//.test(href);

/** Condensed display face for the footer's headings (declared in the site layout). */
const CONDENSED = "font-[family-name:var(--font-oswald)] font-bold uppercase";

/**
 * Dark footer: a "Never miss a drop" sign-up band, then the logo with contact details beside the
 * link columns (Studio → Footer), then the copyright with the sister brands' sites.
 */
export async function SiteFooter() {
  const [s, f, footerPages, brands, user] = await Promise.all([
    getSiteSettings(),
    getFooterSettings(),
    getFooterPages(),
    getBrands().catch(() => []),
    getCurrentUser().catch(() => null),
  ]);
  const portalName = s.portalName ?? "Dealer Portal";
  const year = String(new Date().getFullYear());
  const copyright = (f.copyright ?? `© {year} ${BRANDING.brandName} · All rights reserved`).replaceAll("{year}", year);

  // Footer pages + contact form, the policies, then the admin's own columns.
  const infoLinks = [
    ...footerPages.map((p) => ({ label: p.title, href: `/p/${p.slug}` })),
    ...(f.showContact ? [{ label: "Contact", href: "/contact" }] : []),
  ];
  const policyLinks = f.showPolicies ? LEGAL_PAGES.map((p) => ({ label: p.title, href: `/legal/${p.slug}` })) : [];
  const columns = [
    ...(infoLinks.length ? [{ title: "Info", links: infoLinks }] : []),
    ...(policyLinks.length ? [{ title: "Policies", links: policyLinks }] : []),
    ...f.columns,
  ];
  // Sister brands with their own site, bottom right (the portal's own brand is the logo).
  const sisters = brands.filter((b) => b.active && b.website && b.name !== BRANDING.brandName);
  const external = [...sisters.map((b) => ({ label: b.name, url: b.website! })), ...f.social.map((x) => ({ label: x.platform, url: x.url }))];

  const link = "font-nav text-sm uppercase tracking-wide text-white/80 transition-colors hover:text-accent";

  return (
    <footer className="mt-auto bg-[#0b0b0c] text-white">
      {/* Sign-up band. Not on Promotions, which has its own sign-up box. */}
      <HideOnPaths paths={["/promotions"]}>
      <div className="border-b border-white/10">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-x-10 gap-y-4 px-4 py-6 lg:px-6">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <h2 className={`${CONDENSED} text-2xl tracking-wide`}>Never miss a drop</h2>
            <p className="font-nav text-xs text-white/70">New releases, restocks, and dealer offers, straight to your inbox.</p>
          </div>
          <NewsletterForm email={user?.email ?? null} />
        </div>
      </div>
      </HideOnPaths>

      {/* Logo + contact, link columns */}
      <div className="mx-auto grid max-w-screen-2xl gap-10 px-4 py-12 lg:grid-cols-12 lg:px-6">
        <div className="space-y-5 lg:col-span-4">
          <Link href="/" className="inline-flex flex-col items-center gap-2">
            {s.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.logoUrl} alt={portalName} className="h-10 w-auto" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={BRANDING.wordmark} alt={portalName} width={300} height={65} className="h-10 w-auto" />
            )}
            <span className=" block text-center font-nav text-[10px] font-bold uppercase leading-none tracking-[0.35em] text-white/70">Dealer Portal</span>
          </Link>
          <div className="space-y-1 font-nav text-xs leading-relaxed">
            {/* Studio → Footer → Tagline: put the street address here, one line per row. */}
            {f.tagline && <p className="whitespace-pre-line text-white/85">{f.tagline}</p>}
            {s.supportPhone && (
              <p>
                <a href={`tel:${s.supportPhone.replace(/[^\d+]/g, "")}`} className="text-accent transition-colors hover:text-white">{s.supportPhone}</a>
              </p>
            )}
            {s.supportEmail && (
              <p>
                <a href={`mailto:${s.supportEmail}`} className="text-accent transition-colors hover:text-white">{s.supportEmail}</a>
              </p>
            )}
          </div>
        </div>

        {columns.length > 0 && (
          <div className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-4 lg:col-span-8">
            {columns.slice(0, 4).map((c) => (
              <div key={c.title}>
                <h2 className={`${CONDENSED} border-b border-white/15 pb-3 text-lg tracking-wide text-accent`}>{c.title}</h2>
                <ul className="mt-4 space-y-2.5">
                  {c.links.map((l) => (
                    <li key={`${l.href}-${l.label}`}>
                      {isExternal(l.href) || l.href.startsWith("mailto:") || l.href.startsWith("tel:") ? (
                        <a href={l.href} className={link} {...(isExternal(l.href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                          {l.label}
                        </a>
                      ) : (
                        <Link href={l.href} className={link}>{l.label}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Copyright, sister sites */}
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-5 font-nav text-[11px] uppercase tracking-[0.15em] text-white/75 lg:px-6">
          <p>{copyright}</p>
          {external.length > 0 && (
            <ul className="flex flex-wrap gap-x-6 gap-y-1">
              {external.map((x) => (
                <li key={x.url}>
                  <a href={x.url} target="_blank" rel="noopener noreferrer" className="group inline-flex items-center gap-1.5 transition-colors hover:text-white">
                    {x.label}
                    <span className="text-accent transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true">↗</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </footer>
  );
}
