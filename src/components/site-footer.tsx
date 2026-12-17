import Link from "next/link";
import { getFooterPages, getFooterSettings, getSiteSettings } from "@/sanity/content";
import { LEGAL_PAGES } from "@/lib/legal";
import { BRANDING } from "@/lib/branding";

/** Literal classes so Tailwind keeps the icons. */
const SOCIAL_ICON: Record<string, string> = {
  facebook: "icon-[lucide--facebook]",
  instagram: "icon-[lucide--instagram]",
  youtube: "icon-[lucide--youtube]",
  twitter: "icon-[lucide--twitter]",
  linkedin: "icon-[lucide--linkedin]",
  website: "icon-[lucide--globe]",
};

const isExternal = (href: string) => /^https?:\/\//.test(href);

export async function SiteFooter() {
  // The brand logos are in the header navigation (src/components/brand-logos.tsx).
  const [s, f, footerPages] = await Promise.all([getSiteSettings(), getFooterSettings(), getFooterPages()]);
  const portalName = s.portalName ?? "Dealer Portal";
  const year = String(new Date().getFullYear());
  const copyright = (f.copyright ?? `© {year} ${portalName}. All rights reserved.`).replaceAll("{year}", year);

  // Footer pages + contact form, the policies, then the admin's own columns.
  const infoLinks = [
    ...footerPages.map((p) => ({ label: p.title, href: `/p/${p.slug}` })),
    ...(f.showContact ? [{ label: "Contact us", href: "/contact" }] : []),
  ];
  const policyLinks = f.showPolicies ? LEGAL_PAGES.map((p) => ({ label: p.title, href: `/legal/${p.slug}` })) : [];
  const columns = [
    ...(infoLinks.length ? [{ title: "Information", links: infoLinks }] : []),
    ...(policyLinks.length ? [{ title: "Policies", links: policyLinks }] : []),
    ...f.columns,
  ];

  const heading = "mb-3 font-display text-xs font-semibold uppercase tracking-widest text-accent-light";
  const link = "group inline-flex items-center gap-2 text-white/70 transition-colors hover:text-white";

  return (
    <footer className="relative mt-auto overflow-hidden border-t-2 border-accent bg-linear-to-br from-ink via-ink-soft to-header-end text-sm text-white">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-accent/15 blur-3xl" />

      <div className="relative mx-auto grid max-w-screen-2xl gap-8 px-4 py-8 lg:px-6 lg:grid-cols-12">
        {/* Portal + support */}
        <div className="space-y-3 lg:col-span-5">
          <Link href="/" className="group inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight">
            {s.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.logoUrl} alt="" className="h-8 rounded-md bg-white px-1.5 py-1" />
            ) : (
              // The brand's wordmark (src/lib/branding.ts) stands in for the name, unless Studio has a logo uploaded.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={BRANDING.wordmark}
                alt={portalName}
                width={300}
                height={65}
                className="h-9 w-auto transition-transform duration-300 group-hover:scale-105"
              />
            )}
            {s.logoUrl && <span className="transition-colors group-hover:text-accent-light">{portalName}</span>}
          </Link>
          {f.tagline && <p className="max-w-xs whitespace-pre-line text-white/60">{f.tagline}</p>}
          {(s.supportEmail || s.supportPhone) && (
            <ul className="space-y-1.5">
              {s.supportEmail && (
                <li>
                  <a href={`mailto:${s.supportEmail}`} className={link}>
                    <span className="icon-[lucide--mail] h-4 w-4 text-accent-light" aria-hidden="true" /> {s.supportEmail}
                  </a>
                </li>
              )}
              {s.supportPhone && (
                <li>
                  <a href={`tel:${s.supportPhone.replace(/[^\d+]/g, "")}`} className={link}>
                    <span className="icon-[lucide--phone] h-4 w-4 text-accent-light" aria-hidden="true" /> {s.supportPhone}
                  </a>
                </li>
              )}
            </ul>
          )}
          {f.social.length > 0 && (
            <ul className="flex gap-2">
              {f.social.map((x) => (
                <li key={x.url}>
                  <a
                    href={x.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={x.platform}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-white/70 ring-1 ring-white/10 transition hover:-translate-y-0.5 hover:bg-accent hover:text-white hover:ring-accent"
                  >
                    <span className={`${SOCIAL_ICON[x.platform] ?? SOCIAL_ICON.website} h-4 w-4`} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Link columns */}
        {columns.length > 0 && (
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:col-span-7">
            {columns.map((c) => (
              <div key={c.title}>
                <h2 className={heading}>{c.title}</h2>
                <ul className="space-y-1.5">
                  {c.links.map((l) => (
                    <li key={`${l.href}-${l.label}`}>
                      {isExternal(l.href) || l.href.startsWith("mailto:") || l.href.startsWith("tel:") ? (
                        <a href={l.href} className={link} {...(isExternal(l.href) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                          <span className="icon-[lucide--chevron-right] h-3.5 w-3.5 text-accent-light transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                          {l.label}
                        </a>
                      ) : (
                        <Link href={l.href} className={link}>
                          <span className="icon-[lucide--chevron-right] h-3.5 w-3.5 text-accent-light transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                          {l.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="relative border-t border-white/10">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 lg:px-6 text-xs text-white/50">
          <p>{copyright}</p>
        </div>
      </div>
    </footer>
  );
}
