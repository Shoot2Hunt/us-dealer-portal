"use client";

import { useState } from "react";
import { keyOf, MENU_FIELDS, SECTION_TYPES } from "@/lib/admin-data/content-defs";
import type { Field, Values } from "@/lib/admin-data/defs";
import { blockSize, moveBlock, stepBlock } from "@/lib/menu-order";
import { FieldInput } from "./field-input";
import { useLinkName } from "./link-picker";

const rowsOf = (v: unknown) => (Array.isArray(v) ? (v as Values[]) : []);
const tool = "flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-panel hover:text-fg disabled:opacity-30";

function Tool({ icon, label, onClick, disabled }: { icon: string; label: string; onClick: () => void; disabled?: boolean }) {
  return <button type="button" className={tool} aria-label={label} title={label} disabled={disabled} onClick={onClick}><span className={`${icon} h-4 w-4`} aria-hidden="true" /></button>;
}

function Fields({ fields, row, prefix, onChange }: { fields: Field[]; row: Values; prefix: string; onChange: (row: Values) => void }) {
  return (
    <div className="grid gap-4 border-t border-line p-3 sm:grid-cols-2">
      {fields.filter((f) => !f.hidden?.(row)).map((f) => (
        <div key={f.name} className={f.half ? "" : "sm:col-span-2"}>
          <FieldInput field={f} prefix={prefix} value={row[f.name]} onChange={(v) => onChange({ ...row, [f.name]: v })} />
        </div>
      ))}
    </div>
  );
}

/** The header menu: a list like WordPress's Menus screen, one level of dropdowns. */
export function MenuEditor({ value, onChange }: { value: unknown; onChange: (v: unknown) => void }) {
  const rows = rowsOf(value);
  const linkName = useLinkName();
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [grabbed, setGrabbed] = useState<string | null>(null);
  const key = (r: Values) => String(r._key);
  const set = (i: number, row: Values) => onChange(rows.map((r, j) => (j === i ? row : r)));
  const add = () => {
    const row = { _key: keyOf({}), label: "", link: null, nested: false };
    onChange([...rows, row]);
    setOpen(row._key);
  };
  const drop = () => {
    if (drag) onChange(moveBlock(rows, drag.from, drag.to));
    setDrag(null);
    setGrabbed(null);
  };
  const line = (i: number) => (drag?.to === i ? <div className="my-1 h-0.5 rounded bg-accent" aria-hidden="true" /> : null);

  return (
    <div onDragOver={(e) => drag && e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(); }}>
      {!rows.length && <p className="mb-3 rounded border border-dashed border-line px-3 py-4 text-center text-sm text-muted">No items yet.</p>}
      <ul>
        {rows.map((r, i) => {
          const nested = r.nested === true;
          const name = String(r.label || "New item");
          const goes = linkName(r.link) || (blockSize(rows, i) > 1 ? "Dropdown" : "No link");
          return (
            <li
              key={key(r)} className={`py-1 ${nested ? "ml-6 sm:ml-10" : ""} ${drag?.from === i ? "opacity-50" : ""}`}
              // Only the handle starts a drag, so text in the open fields can still be selected.
              draggable={grabbed === key(r)}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", name); setDrag({ from: i, to: i }); }}
              onDragEnd={() => { setDrag(null); setGrabbed(null); }}
              onDragOver={(e) => {
                if (!drag) return;
                const box = e.currentTarget.getBoundingClientRect();
                const to = e.clientY > box.top + box.height / 2 ? i + 1 : i;
                if (to !== drag.to) setDrag({ ...drag, to });
              }}
            >
              {line(i)}
              <div className="rounded border border-line bg-surface">
                <div className="flex items-center gap-1 px-2 py-1.5">
                  <span className="icon-[lucide--grip-vertical] h-4 w-4 shrink-0 cursor-grab text-muted max-sm:hidden" aria-hidden="true" onPointerDown={() => setGrabbed(key(r))} onPointerUp={() => setGrabbed(null)} />
                  <button type="button" className="min-w-0 flex-1 px-1 py-1 text-left text-sm" aria-expanded={open === key(r)} onClick={() => setOpen(open === key(r) ? null : key(r))}>
                    <span className="font-medium">{name}</span> <span className="ml-1 break-all text-xs text-muted">{goes}</span>
                  </button>
                  <div className="flex shrink-0 flex-wrap justify-end">
                    <Tool icon="icon-[lucide--arrow-up]" label={`Move ${name} up`} disabled={stepBlock(rows, i, -1) === rows} onClick={() => onChange(stepBlock(rows, i, -1))} />
                    <Tool icon="icon-[lucide--arrow-down]" label={`Move ${name} down`} disabled={stepBlock(rows, i, 1) === rows} onClick={() => onChange(stepBlock(rows, i, 1))} />
                    {nested ? (
                      <Tool icon="icon-[lucide--indent-decrease]" label={`Take ${name} out of the dropdown`} onClick={() => set(i, { ...r, nested: false })} />
                    ) : (
                      // An item with its own dropdown can't go into another: there's only one level.
                      <Tool icon="icon-[lucide--indent-increase]" label={`Put ${name} in the dropdown above`} disabled={i === 0 || blockSize(rows, i) > 1} onClick={() => set(i, { ...r, nested: true })} />
                    )}
                    <Tool icon="icon-[lucide--trash-2]" label={`Remove ${name}`} onClick={() => onChange(rows.filter((_, j) => j !== i).map((x, j) => (j === 0 && x.nested === true ? { ...x, nested: false } : x)))} />
                  </div>
                </div>
                {open === key(r) && <Fields fields={MENU_FIELDS} row={r} prefix={`menu-${key(r)}-`} onChange={(row) => set(i, row)} />}
              </div>
            </li>
          );
        })}
      </ul>
      {line(rows.length)}
      <button type="button" className="btn-ghost mt-2" onClick={add}><span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> Add item</button>
    </div>
  );
}

/** Announcement bars, contact bars and promo banners around the header, in order. */
export function SectionsEditor({ value, onChange }: { value: unknown; onChange: (v: unknown) => void }) {
  const rows = rowsOf(value);
  const [open, setOpen] = useState<string | null>(null);
  const set = (i: number, row: Values) => onChange(rows.map((r, j) => (j === i ? row : r)));
  const swap = (i: number, j: number) => onChange(rows.map((r, k) => (k === i ? rows[j]! : k === j ? rows[i]! : r)));
  const add = (type: string) => {
    const row: Values = { _key: keyOf({}), _type: type };
    for (const f of SECTION_TYPES[type]!.fields) row[f.name] = "default" in f ? f.default : f.type === "boolean" ? false : f.type === "rows" ? [] : null;
    onChange([...rows, row]);
    setOpen(String(row._key));
  };
  return (
    <div className="space-y-2">
      {rows.map((r, i) => {
        const type = SECTION_TYPES[String(r._type)];
        if (!type) return null;
        const key = String(r._key);
        return (
          <div key={key} className="rounded border border-line bg-surface">
            <div className="flex items-center gap-1 px-2 py-1.5">
              <button type="button" className="flex min-w-0 flex-1 items-center gap-2 px-1 py-1 text-left text-sm" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
                <span className={`${type.icon} h-4 w-4 shrink-0 text-muted`} aria-hidden="true" />
                <span className="min-w-0"><span className="font-medium">{type.title}</span> <span className="ml-1 break-words text-xs text-muted">{type.name(r)}</span></span>
                {r.enabled === false && <span className="badge shrink-0 bg-panel text-muted">Off</span>}
              </button>
              <Tool icon="icon-[lucide--arrow-up]" label={`Move ${type.title} up`} disabled={i === 0} onClick={() => swap(i, i - 1)} />
              <Tool icon="icon-[lucide--arrow-down]" label={`Move ${type.title} down`} disabled={i === rows.length - 1} onClick={() => swap(i, i + 1)} />
              <Tool icon="icon-[lucide--trash-2]" label={`Remove ${type.title}`} onClick={() => onChange(rows.filter((_, j) => j !== i))} />
            </div>
            {open === key && <Fields fields={type.fields} row={r} prefix={`section-${key}-`} onChange={(row) => set(i, row)} />}
          </div>
        );
      })}
      {rows.length < 8 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {Object.entries(SECTION_TYPES).map(([type, t]) => (
            <button key={type} type="button" className="btn-ghost" onClick={() => add(type)}><span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> {t.title}</button>
          ))}
        </div>
      )}
    </div>
  );
}
