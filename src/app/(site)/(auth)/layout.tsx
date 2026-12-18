import { getSiteSettings } from "@/sanity/content";
import Link from "next/link";
import { PageTransition } from "@/components/page-transition";
import { LEGAL_PAGES } from "@/lib/legal";
import { BRANDING } from "@/lib/branding";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const s = await getSiteSettings();
  return (
    <>
      <main className="relative flex flex-1 items-center justify-center overflow-hidden bg-linear-to-br from-ink via-ink-soft to-header-end px-4 py-12">
        {/* Soft accent glows behind the card */}
        <div aria-hidden="true" className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-accent/30 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -right-24 h-[28rem] w-[28rem] rounded-full bg-gold/15 blur-3xl" />
        <div className="relative w-full max-w-md animate-fade-up">
          <div className="mb-6 text-center">
            {s.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.logoUrl} alt={s.portalName ?? "Dealer Portal"} className="mx-auto h-16 rounded-xl bg-white px-4 py-2 shadow-lg" />
            ) : (
              // The brand's wordmark (src/lib/branding.ts), so dealers know whose portal this is.
              <div className="flex flex-col items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <Link href="/login"><img src={BRANDING.wordmark} alt={BRANDING.brandName} width={300} height={65} className="h-auto w-64 drop-shadow-lg" /></Link>
                <p className="font-display text-xs font-semibold uppercase tracking-[0.3em] text-white/70">Dealer Portal</p>
              </div>
            )}
          </div>
          <div className="card border-white/10 shadow-2xl shadow-black/40">
            <PageTransition>{children}</PageTransition>
          </div>
          {(s.supportEmail || s.supportPhone) && (
            <p className="mt-4 text-center text-xs text-white/60">
              Please email us at {s.supportEmail} {s.supportPhone && `· ${s.supportPhone}`} for questions.
            </p>
          )}
          {/* No site footer on the sign-in pages; the policies stay one click away. */}
          <nav aria-label="Policies" className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-white/50">
            {LEGAL_PAGES.map((p) => (
              <Link key={p.slug} href={`/legal/${p.slug}`} className="transition-colors hover:text-white">{p.title}</Link>
            ))}
          </nav>
        </div>
      </main>
    </>
  );
}
