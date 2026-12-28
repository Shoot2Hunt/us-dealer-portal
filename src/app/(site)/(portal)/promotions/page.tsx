import Link from "next/link";
import { can } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { getPromotions } from "@/lib/portal-data";
import { NewsletterForm } from "@/components/newsletter-form";
import { PromoCard, promoTiming } from "./promo-card";

export const metadata = { title: "Promotions" };

export default async function PromotionsPage() {
  const user = await requireUser();
  const promos = (await getPromotions()).map((p) => ({ ...p, t: promoTiming(p) }));
  // Admins only: the button and each card's Edit link go to the editor in Admin.
  const canEdit = can(user, "content.edit");
  const editHref = (id: string) => (canEdit ? `/admin/promotions/${encodeURIComponent(id)}` : undefined);
  const running = promos.filter((p) => p.t.running);
  const upcoming = promos.filter((p) => !p.t.running);

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold">
            <span className="icon-[lucide--badge-percent] h-8 w-8 text-accent" aria-hidden="true" /> Promotions
          </h1>
          <p className="mt-1 text-sm text-muted">Current deals for dealers. Sale prices apply automatically.</p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/promotions" className="btn-ghost">Manage promotions</Link>
            <Link href="/admin/promotions/new" className="btn-accent">
              <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> New Promotion
            </Link>
          </div>
        )}
      </div>

      {running.length === 0 && (
        <div className="card flex flex-col items-center gap-3 py-12 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent">
            <span className="icon-[lucide--tag] h-8 w-8" aria-hidden="true" />
          </span>
          <p className="font-display text-lg font-semibold">No promotions running right now</p>
          <p className="text-sm text-muted">Check back soon{upcoming.length ? " — something's coming up below." : "."}</p>
        </div>
      )}

      {running.length > 0 && (
        <div className="grid gap-6 md:grid-cols-2">
          {running.map((p, i) => (
            <PromoCard key={p.id} promo={p} timingLabel={p.t.label} urgent={p.t.urgent} index={i} editHref={editHref(p.id)} />
          ))}
        </div>
      )}

      {/* Same Mailchimp signup as the footer (src/lib/newsletter-actions.ts). */}
      <section aria-labelledby="promo-newsletter" className="relative overflow-hidden rounded-2xl border border-line bg-ink px-6 py-8 text-white shadow-md shadow-ink/10 sm:px-10">
        <span className="icon-[lucide--mail] pointer-events-none absolute -right-6 -top-6 h-40 w-40 text-white/5" aria-hidden="true" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <h2 id="promo-newsletter" className="font-[family-name:var(--font-oswald)] text-3xl font-bold uppercase tracking-wide">Never miss a deal</h2>
            <p className="mt-1 font-nav text-xs leading-relaxed text-white/70">Get new promotions, restocks and dealer offers in your inbox as soon as they go live.</p>
          </div>
          <NewsletterForm email={user.email} id="promo-newsletter-email" />
        </div>
      </section>

      {upcoming.length > 0 && (
        <section className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <span className="icon-[lucide--calendar-clock] h-5 w-5 text-accent" aria-hidden="true" /> Coming up
          </h2>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((p, i) => (
              <PromoCard key={p.id} promo={p} timingLabel={p.t.label} urgent={false} index={i} upcoming editHref={editHref(p.id)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
