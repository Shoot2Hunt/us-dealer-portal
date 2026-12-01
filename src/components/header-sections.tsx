import Link from "next/link";
import type { Announcement, HeaderSection, SectionColor } from "@/sanity/content";
import { DismissibleBar } from "./dismissible-bar";

/** Section colors from Studio → Appearance → Header → Sections. Literal classes so Tailwind keeps them. */
const BAR: Record<SectionColor, string> = {
  accent: "bg-accent text-white",
  dark: "bg-ink text-white",
  gold: "bg-gold text-ink",
  green: "bg-green-700 text-white",
  red: "bg-red-700 text-white",
  blue: "bg-blue-700 text-white",
};
const PROMO: Record<SectionColor, string> = {
  accent: "from-accent-dark via-accent to-accent-light text-white",
  dark: "from-ink via-ink-soft to-header-end text-white",
  gold: "from-gold to-amber-300 text-ink",
  green: "from-green-900 to-green-600 text-white",
  red: "from-red-900 to-red-600 text-white",
  blue: "from-blue-900 to-blue-600 text-white",
};

function SmartLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return /^https?:\/\//.test(href) ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  ) : href.startsWith("/") ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

/**
 * Active announcements (Studio → Content → Announcements) as bars across the top of every portal
 * page, newest first. Dealers can close one; it comes back if the announcement is edited.
 */
export function AnnouncementBars({ announcements }: { announcements: Announcement[] }) {
  if (!announcements.length) return null;
  return (
    <div role="region" aria-label="Announcements">
      {announcements.map((a) => (
        <DismissibleBar key={a._id} id={`announcement:${a._id}:${a.title}:${a.body ?? ""}`}>
          <div className={`${BAR.accent} border-b border-black/10 px-10 py-2 text-center text-sm`}>
            <span className="icon-[lucide--megaphone] mr-2 inline-block h-4 w-4 align-[-3px]" aria-hidden="true" />
            <strong className="font-semibold">{a.title}</strong>
            {a.body && <span className="opacity-90"> — {a.body}</span>}
          </div>
        </DismissibleBar>
      ))}
    </div>
  );
}

/** Announcement bars, contact bars and promo banners for one side of the header, in Studio order. */
export function HeaderSections({ sections, position, fallbackPhone, fallbackEmail }: { sections: HeaderSection[]; position: "above" | "below"; fallbackPhone?: string; fallbackEmail?: string }) {
  const here = sections.filter((s) => s.position === position);
  if (!here.length) return null;
  return (
    <>
      {here.map((s) => {
        if (s.type === "announcement") {
          const bar = (
            <div className={`${BAR[s.color]} px-10 py-2 text-center text-sm font-medium`}>
              {s.message}
              {s.link && (
                <SmartLink href={s.link.href} className="ml-2 inline-flex items-center gap-1 font-semibold underline underline-offset-2 hover:no-underline">
                  {s.link.label} <span className="icon-[lucide--arrow-right] h-3.5 w-3.5" aria-hidden="true" />
                </SmartLink>
              )}
            </div>
          );
          // Keyed by the text too, so editing the message shows it again to dealers who closed it.
          return s.dismissible ? <DismissibleBar key={s.key} id={`${s.key}:${s.message}`}>{bar}</DismissibleBar> : <div key={s.key}>{bar}</div>;
        }

        if (s.type === "contact") {
          const phone = s.phone ?? fallbackPhone;
          const email = s.email ?? fallbackEmail;
          return (
            <div key={s.key} className={`${BAR[s.color]} text-xs`}>
              <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-1.5">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 opacity-90">
                  {phone && (
                    <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 hover:underline">
                      <span className="icon-[lucide--phone] h-3.5 w-3.5" aria-hidden="true" /> {phone}
                    </a>
                  )}
                  {email && (
                    <a href={`mailto:${email}`} className="inline-flex items-center gap-1.5 hover:underline">
                      <span className="icon-[lucide--mail] h-3.5 w-3.5" aria-hidden="true" /> {email}
                    </a>
                  )}
                  {s.note && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="icon-[lucide--clock] h-3.5 w-3.5" aria-hidden="true" /> {s.note}
                    </span>
                  )}
                </div>
                {s.links.length > 0 && (
                  <nav className="flex items-center gap-4">
                    {s.links.map((l) => (
                      <SmartLink key={`${l.href}-${l.label}`} href={l.href} className="opacity-90 hover:underline hover:opacity-100">
                        {l.label}
                      </SmartLink>
                    ))}
                  </nav>
                )}
              </div>
            </div>
          );
        }

        return (
          <div key={s.key} className={`relative overflow-hidden bg-linear-to-r ${PROMO[s.color]}`}>
            {s.imageUrl && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`${s.imageUrl}?w=1920&auto=format`} alt="" className="absolute inset-0 h-full w-full object-cover" />
                <div className="absolute inset-0 bg-linear-to-r from-black/75 via-black/50 to-black/20" aria-hidden="true" />
              </>
            )}
            <div className={`relative mx-auto flex max-w-7xl flex-col items-start gap-3 px-4 py-6 sm:flex-row sm:items-center sm:justify-between ${s.imageUrl ? "text-white" : ""}`}>
              <div>
                <p className="font-display text-xl font-bold tracking-tight sm:text-2xl">{s.heading}</p>
                {s.text && <p className="mt-1 text-sm opacity-85">{s.text}</p>}
              </div>
              {s.button && (
                <SmartLink href={s.button.href} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-ink shadow-md transition hover:-translate-y-0.5 hover:shadow-lg">
                  {s.button.label} <span className="icon-[lucide--arrow-right] h-4 w-4" aria-hidden="true" />
                </SmartLink>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}
