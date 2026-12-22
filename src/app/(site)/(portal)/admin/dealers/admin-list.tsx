"use client";

import { useMemo, useState } from "react";
import { ADMIN_COLUMNS } from "./admin-columns";

export type AdminItem = {
  id: string;
  /** Lower-cased text the search box matches (name, email, role). */
  search: string;
  role: string;
  brandSlug: string | null;
  status: "active" | "suspended";
  /** The row itself (a server-rendered form). */
  row: React.ReactNode;
};

/**
 * Admin → Dealers & admins → Admins: a header with search, brand and status filters and
 * "Add Admin" (which opens `addForm`), then the admins as a table. Filtering only hides rows;
 * each row is its own server-rendered form.
 */
export function AdminList({ items, brands, addForm }: { items: AdminItem[]; brands: { key: string; name: string }[]; addForm?: React.ReactNode }) {
  const [q, setQ] = useState("");
  const [brand, setBrand] = useState("");
  const [status, setStatus] = useState("");
  const [adding, setAdding] = useState(false);

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return new Set(
      items
        .filter(
          (a) =>
            words.every((w) => a.search.includes(w)) &&
            (!status || a.status === status) &&
            // Admins and super admins work across every brand; brand admins only their own.
            (!brand || a.role !== "brand_admin" || a.brandSlug === brand),
        )
        .map((a) => a.id),
    );
  }, [items, q, brand, status]);
  const filtered = Boolean(q.trim() || brand || status);

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-accent/10 text-accent" aria-hidden="true">
            <span className="icon-[lucide--users-round] h-6 w-6" />
          </span>
          <div>
            <h2 className="text-xl font-semibold">Admin users</h2>
            <p className="text-sm text-muted">Manage administrator accounts, roles and brand access.</p>
          </div>
        </div>
        {/* Search, filters and Add admin on one line (they wrap only on narrow screens). */}
        <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
        <label className="relative min-w-48 flex-1">
          <span className="sr-only">Search admins</span>
          <span className="icon-[lucide--search] pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search admins…" className="input pl-9" />
        </label>
        <IconSelect icon="icon-[lucide--tag]" label="Brand" value={brand} onChange={setBrand}>
          <option value="">All brands</option>
          {brands.map((b) => <option key={b.key} value={b.key}>{b.name}</option>)}
        </IconSelect>
        <IconSelect icon="icon-[lucide--activity]" label="Status" value={status} onChange={setStatus}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </IconSelect>
        {addForm && (
          <button type="button" className="btn-accent shrink-0 whitespace-nowrap" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
            <span className={`${adding ? "icon-[lucide--x]" : "icon-[lucide--plus]"} h-4 w-4`} aria-hidden="true" />
            {adding ? "Close" : "Add admin"}
          </button>
        )}
        </div>
      </div>

      {adding && addForm}

      <div className="overflow-hidden rounded-xl border border-line bg-surface text-sm shadow-sm">
        <div className={`hidden gap-4 border-b border-line px-5 py-3 font-medium text-muted md:grid ${ADMIN_COLUMNS}`}>
          <span>User</span>
          <span>Role</span>
          <span>Brand access</span>
          <span>Status</span>
          <span>Actions</span>
        </div>
        <ul className="divide-y divide-line">
          {items.map((a) => (
            <li key={a.id} hidden={!shown.has(a.id)} className="px-5 py-4 transition-colors hover:bg-panel/40">
              {a.row}
            </li>
          ))}
        </ul>
        {!shown.size && <p className="px-5 py-6 text-center text-muted">{filtered ? "No admins match these filters." : "No admins yet."}</p>}
      </div>
      {filtered && (
        <p className="text-xs text-muted" aria-live="polite">
          Showing {shown.size} of {items.length} admins ·{" "}
          <button type="button" className="text-accent hover:underline" onClick={() => { setQ(""); setBrand(""); setStatus(""); }}>
            Clear filters
          </button>
        </p>
      )}
    </div>
  );
}

function IconSelect({ icon, label, value, onChange, children }: { icon: string; label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="relative shrink-0">
      <span className="sr-only">{label}</span>
      <span className={`${icon} pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted`} aria-hidden="true" />
      <select value={value} onChange={(e) => onChange(e.target.value)} className="input w-auto shrink-0 pl-9">
        {children}
      </select>
    </label>
  );
}
