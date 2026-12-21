"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";

const DEALER_FILTERS = {
  attention: "Needs attention",
  pending: "Pending approval",
  "net-requested": "Net terms requested",
  "on-terms": "On Net terms",
  licence: "Licence expired or expiring",
  suspended: "Suspended",
  "no-password": "No password yet",
} as const;

export type DealerFlag = keyof typeof DEALER_FILTERS;

export type DealerItem = {
  id: string;
  /** Lower-cased text the search box matches against (company, name, email, FFL). */
  search: string;
  flags: DealerFlag[];
  tier: string;
  /** Shown in the always-visible header row. */
  summary: ReactNode;
  /** Quick-action buttons at the right of the header, shown on hover. */
  actions: ReactNode;
  /** The full editing form, shown when expanded. */
  body: ReactNode;
};

type View = { q: string; filter: DealerFlag | ""; tier: string; open: string[] };
const STORAGE_KEY = "admin-dealers-view";

/**
 * Dealer cards that collapse to one line, with a search box and filters.
 * The view (filters + which cards are open) survives the redirect after saving a dealer;
 * the dealer named in the URL hash (#dealer-<id>) is always opened.
 */
export function DealerList({ items, tiers }: { items: DealerItem[]; tiers: string[] }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<DealerFlag | "">("");
  const [tier, setTier] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [restored, setRestored] = useState(false);

  // Restore after hydration (sessionStorage isn't available on the server), then open the hashed dealer.
  useEffect(() => {
    let view: Partial<View> = {};
    try {
      view = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "{}");
    } catch {}
    const nextOpen = new Set(view.open ?? []);
    const hashed = hashedDealer();
    if (hashed) nextOpen.add(hashed);
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from sessionStorage */
    setQ(view.q ?? "");
    setFilter(view.filter && view.filter in DEALER_FILTERS ? view.filter : "");
    setTier(view.tier ?? "");
    setOpen(nextOpen);
    setRestored(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    if (hashed) requestAnimationFrame(() => document.getElementById(`dealer-${hashed}`)?.scrollIntoView());

    const onHash = () => {
      const id = hashedDealer();
      if (id) setOpen((prev) => new Set(prev).add(id));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!restored) return;
    const view: View = { q, filter, tier, open: [...open] };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(view));
  }, [restored, q, filter, tier, open]);

  const visible = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(
      (d) => words.every((w) => d.search.includes(w)) && (!filter || d.flags.includes(filter)) && (!tier || d.tier === tier),
    );
  }, [items, q, filter, tier]);

  const shown = useMemo(() => new Set(visible.map((d) => d.id)), [visible]);

  const counts = useMemo(() => {
    const c: Partial<Record<DealerFlag, number>> = {};
    for (const d of items) for (const f of d.flags) c[f] = (c[f] ?? 0) + 1;
    return c;
  }, [items]);

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const filtered = Boolean(q.trim() || filter || tier);
  const allOpen = visible.length > 0 && visible.every((d) => open.has(d.id));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Search dealers</span>
          <span className="icon-[lucide--search] pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search company, name, email or FFL"
            className="input pl-9"
          />
        </label>
        <label>
          <span className="sr-only">Show</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value as DealerFlag | "")} className="input w-auto">
            <option value="">All dealers</option>
            {(Object.entries(DEALER_FILTERS) as [DealerFlag, string][]).map(([k, label]) => (
              <option key={k} value={k}>
                {label} ({counts[k] ?? 0})
              </option>
            ))}
          </select>
        </label>
        {tiers.length > 1 && (
          <label>
            <span className="sr-only">Tier</span>
            <select value={tier} onChange={(e) => setTier(e.target.value)} className="input w-auto">
              <option value="">All tiers</option>
              {tiers.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="btn-ghost"
          disabled={!visible.length}
          onClick={() =>
            setOpen((prev) => {
              const next = new Set(prev);
              for (const d of visible) if (allOpen) next.delete(d.id); else next.add(d.id);
              return next;
            })
          }
        >
          <span className={`${allOpen ? "icon-[lucide--chevrons-down-up]" : "icon-[lucide--chevrons-up-down]"} h-4 w-4`} aria-hidden="true" />
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>

      <p className="text-xs text-muted" aria-live="polite">
        {filtered ? `Showing ${visible.length} of ${items.length} dealers` : `${items.length} dealer${items.length === 1 ? "" : "s"}`}
        {filtered && (
          <>
            {" · "}
            <button type="button" className="text-accent hover:underline" onClick={() => { setQ(""); setFilter(""); setTier(""); }}>
              Clear filters
            </button>
          </>
        )}
      </p>

      {!visible.length && filtered && <p className="card text-sm text-muted">No dealers match these filters.</p>}

      {items.map((d) => {
        const isOpen = open.has(d.id);
        return (
          // Filtered-out and collapsed cards stay mounted (just hidden) so unsaved edits aren't lost.
          <div key={d.id} id={`dealer-${d.id}`} hidden={!shown.has(d.id)} className="card scroll-mt-24 p-0">
            <div className="group flex items-start rounded-lg hover:bg-panel/60">
              <button
                type="button"
                onClick={() => toggle(d.id)}
                aria-expanded={isOpen}
                aria-controls={`dealer-body-${d.id}`}
                className="flex min-w-0 flex-1 items-start gap-3 rounded-lg py-3 pl-5 text-left text-sm"
              >
                <span
                  className={`icon-[lucide--chevron-right] mt-0.5 h-4 w-4 shrink-0 text-muted transition-transform ${isOpen ? "rotate-90" : ""}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">{d.summary}</span>
              </button>
              {/* Quick actions: shown on hover or keyboard focus, always on touch screens. */}
              <div className="flex shrink-0 items-center gap-1 py-2.5 pr-3 pl-2 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                {d.actions}
              </div>
            </div>
            <div id={`dealer-body-${d.id}`} hidden={!isOpen} className="border-t border-line px-5 py-4">
              {d.body}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function hashedDealer() {
  const m = /^#dealer-(.+)$/.exec(window.location.hash);
  return m ? decodeURIComponent(m[1]) : null;
}
