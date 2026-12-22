"use client";

import { useActionState, useState } from "react";
import { saveTiersAction, type TiersState } from "./actions";

type Row = { key: string; id?: string; name: string; minSpend: string; percentOff: string };
type Initial = { id: string; name: string; minSpend: string; percentOff: string };

const usd0 = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Edit every tier at once, then save them together (the server checks them all, src/lib/tiers.ts). */
export function TiersForm({ initial, counts }: { initial: Initial[]; counts: Record<string, number> }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map((t) => ({ ...t, key: t.id })));
  const [state, action, pending] = useActionState<TiersState, FormData>(saveTiersAction, null);

  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));
  const add = () =>
    setRows((rs) => {
      const top = Math.max(0, ...rs.map((r) => Number(r.minSpend) || 0));
      return [...rs, { key: crypto.randomUUID(), name: `Tier ${rs.length + 1}`, minSpend: String(top + 5000), percentOff: "0" }];
    });

  // Preview in spend order, as dealers will see the ladder.
  const preview = rows
    .filter((r) => r.minSpend.trim() !== "" && Number.isFinite(Number(r.minSpend)))
    .map((r) => ({ name: r.name.trim() || "Unnamed", min: Number(r.minSpend), pct: Number(r.percentOff) || 0 }))
    .sort((a, b) => a.min - b.min);

  const payload = JSON.stringify(rows.map((r) => ({ id: r.id, name: r.name, minSpend: Number(r.minSpend), percentOff: Number(r.percentOff) })));

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="tiers" value={payload} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-2 font-semibold">Tier name</th>
              <th className="px-4 py-2 font-semibold">Paid spend from</th>
              <th className="px-4 py-2 font-semibold">% off retail</th>
              <th className="px-4 py-2 font-semibold">Dealers now</th>
              <th className="px-4 py-2"><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-line last:border-0">
                <td className="px-4 py-2">
                  <input className="input" aria-label="Tier name" value={r.name} maxLength={40} required onChange={(e) => set(r.key, { name: e.target.value })} />
                </td>
                <td className="px-4 py-2">
                  <div className="flex items-center gap-1">
                    <span className="text-muted">$</span>
                    <input
                      className="input w-32"
                      aria-label={`${r.name || "Tier"}: paid spend from, in dollars`}
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      required
                      value={r.minSpend}
                      onChange={(e) => set(r.key, { minSpend: e.target.value })}
                    />
                  </div>
                </td>
                <td className="px-4 py-2">
                  <div className="flex items-center gap-1">
                    <input
                      className="input w-24"
                      aria-label={`${r.name || "Tier"}: % off retail`}
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      inputMode="decimal"
                      required
                      value={r.percentOff}
                      onChange={(e) => set(r.key, { percentOff: e.target.value })}
                    />
                    <span className="text-muted">%</span>
                  </div>
                </td>
                <td className="px-4 py-2 text-muted">{r.id ? (counts[r.id] ?? 0).toLocaleString() : "New"}</td>
                <td className="px-4 py-2 text-right">
                  <button
                    type="button"
                    className="btn-ghost inline-flex items-center gap-1 text-sm text-red-700"
                    onClick={() => remove(r.key)}
                    disabled={rows.length <= 1}
                    title={rows.length <= 1 ? "Keep at least one tier" : undefined}
                  >
                    <span className="icon-[lucide--trash-2] h-4 w-4" aria-hidden="true" /> Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn inline-flex items-center gap-1" onClick={add} disabled={rows.length >= 20}>
          <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> Add tier
        </button>
        <button type="submit" className="btn-accent inline-flex items-center gap-1" disabled={pending}>
          <span className="icon-[lucide--save] h-4 w-4" aria-hidden="true" /> {pending ? "Saving…" : "Save tiers"}
        </button>
        {state?.error && <p key={state.at} role="alert" className="text-sm text-red-700">{state.error}</p>}
        {state?.message && <p key={state.at} role="status" className="text-sm text-green-700">{state.message}</p>}
      </div>

      <div className="card space-y-2 text-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">What dealers will see</p>
        <ol className="flex flex-wrap gap-2 text-center text-xs">
          {preview.map((t, i) => (
            <li key={i} className="min-w-32 flex-1 rounded-md border border-line px-2 py-1.5">
              <span className="font-semibold">{t.name}</span> · {t.pct > 0 ? `${t.pct}% off` : "Standard"}
              <br />
              {t.min ? `${usd0(t.min)}+` : "Starting tier"}
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted">The lowest tier must start at $0, so every dealer is in a tier. Changes apply to prices on the dealer&apos;s next page load.</p>
      </div>
    </form>
  );
}
