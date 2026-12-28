"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { FieldError } from "@/components/field-error";
import { isSecretMarker, type Field, type Values } from "@/lib/admin-data/defs";
import { fromLocalInput, toLocalInput } from "@/lib/promotion-edit";
import { MenuEditor, SectionsEditor } from "./header-editors";
import { ImageField } from "./image-field";
import { LinkPicker } from "./link-picker";
import { LocalDate } from "./local-date";
import { ThemeCards } from "./theme-cards";

/** Only pages have a text editor, and it's big: loaded when one is opened. */
const RichText = dynamic(() => import("./rich-text").then((m) => m.RichText), { ssr: false, loading: () => <p className="py-10 text-sm text-muted">Loading the editor…</p> });

type Props<F extends Field = Field> = {
  field: F;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
  /** Settings pages put the label at the left, like WordPress. */
  side?: boolean;
  /** Known category slugs, offered while typing one. */
  categories?: string[];
  /** Keeps ids unique inside repeated rows. */
  prefix?: string;
  /** The whole record, for a field drawn from others (the custom color theme). */
  values?: Values;
  /** Shown under the box (the price preview). */
  after?: React.ReactNode;
};

const isCategory = (f: Field) => /categor/i.test(f.name);
const strings = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

/** One field of a record or settings page, drawn from its definition in src/lib/admin-data/defs.ts. */
export function FieldInput(props: Props) {
  const { field, value, onChange, error, side, categories, prefix = "", values = {}, after } = props;
  const id = `f-${prefix}${field.name}`;
  const describedBy = [error ? `${id}-error` : "", field.description ? `${id}-help` : ""].filter(Boolean).join(" ") || undefined;
  const aria = { "aria-invalid": Boolean(error), "aria-describedby": describedBy };
  const help = field.description && <p id={`${id}-help`} className="mt-1 text-xs text-muted">{field.description}</p>;
  // These need the full width, and have a heading over them already.
  const wide = (field.type === "custom" && field.ui !== "link") || (field.type === "select" && field.ui === "themes");
  const oneBox = field.type === "custom" ? field.ui === "link" : !["boolean", "multi", "tags", "rows", "secret", "image"].includes(field.type) && !(field.type === "select" && (field.radio || field.ui));

  if (field.readOnly) return <ReadOnly field={field} value={value} />;

  if (field.type === "boolean") {
    const box = <input id={id} type="checkbox" className="mt-0.5 shrink-0" checked={value === true} onChange={(e) => onChange(e.target.checked)} {...aria} />;
    return (
      <div className={side ? "sm:grid sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-6" : ""}>
        {side && <label htmlFor={id} className="label">{field.title}</label>}
        <div>
          <div className="flex items-start gap-2 text-sm">
            {box}
            {side ? <span className="text-muted">{field.description ? <span id={`${id}-help`}>{field.description}</span> : value === true ? "On" : "Off"}</span> : <label htmlFor={id} className="font-medium">{field.title}</label>}
          </div>
          {!side && help}
          <FieldError id={`${id}-error`}>{error}</FieldError>
        </div>
      </div>
    );
  }

  return (
    <div className={side && !wide ? "sm:grid sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-6" : ""}>
      {oneBox ? <label htmlFor={id} className={`label ${field.required ? "is-required" : ""}`}>{field.title}</label> : <span id={`${id}-label`} className={wide ? "sr-only" : `label ${field.required ? "is-required" : ""}`}>{field.title}</span>}
      <div className={side && !wide ? "max-w-xl" : ""}>
        {control()}
        {/* The image field shows its own, with upload errors. */}
        {field.type !== "image" && <FieldError id={`${id}-error`}>{error}</FieldError>}
        {help}
        {after}
      </div>
    </div>
  );

  function control() {
    const text = typeof value === "string" ? value : "";
    switch (field.type) {
      case "string":
        if (field.ui === "color") return <ColorInput id={id} label={field.title} value={text} onChange={onChange} aria={aria} />;
        return (
          <>
            <input id={id} className="input" value={text} maxLength={field.max} placeholder={field.placeholder} list={isCategory(field) && categories?.length ? `${id}-list` : undefined} onChange={(e) => onChange(e.target.value)} {...aria} />
            {isCategory(field) && <Suggestions id={`${id}-list`} options={categories} />}
          </>
        );
      case "text":
        if (field.code) return <CodeInput id={id} rows={field.rows} value={text} onChange={onChange} aria={aria} />;
        return <textarea id={id} className="input" rows={field.rows ?? 3} maxLength={field.max} value={text} onChange={(e) => onChange(e.target.value)} {...aria} />;
      case "number":
        return <NumberInput id={id} value={value} step={field.integer ? 1 : "any"} min={field.min} max={field.max} onChange={onChange} aria={aria} />;
      case "datetime":
        return <input id={id} type="datetime-local" className="input max-w-64" value={toLocalInput(text || null)} onChange={(e) => onChange(fromLocalInput(e.target.value))} {...aria} />;
      case "date":
        return <input id={id} type="date" className="input max-w-64" value={text} onChange={(e) => onChange(e.target.value || null)} {...aria} />;
      case "image":
        return <ImageField id={id} label={field.title} url={text || null} onChange={onChange} error={error} describedBy={describedBy} />;
      case "custom":
        if (field.ui === "link") return <LinkPicker id={id} value={value} onChange={onChange} aria={aria} />;
        if (field.ui === "menu") return <MenuEditor value={value} onChange={onChange} />;
        if (field.ui === "sections") return <SectionsEditor value={value} onChange={onChange} />;
        return <RichText value={value} onChange={onChange} labelledBy={`${id}-label`} invalid={Boolean(error)} />;
      case "select": {
        if (field.ui === "themes") return <ThemeCards value={value} values={values} onChange={onChange} labelledBy={`${id}-label`} />;
        if (field.radio) {
          return (
            <div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={describedBy} className="space-y-2 text-sm">
              {field.options.map((o) => (
                <label key={String(o.value)} className="flex items-center gap-2"><input type="radio" name={id} checked={o.value === value} onChange={() => onChange(o.value)} /> {o.title}</label>
              ))}
            </div>
          );
        }
        const at = field.options.findIndex((o) => o.value === value);
        return (
          <select id={id} className="input max-w-64" value={at < 0 ? "" : at} onChange={(e) => onChange(e.target.value === "" ? null : (field.options[Number(e.target.value)]?.value ?? null))} {...aria}>
            {(!field.required || at < 0) && <option value="">—</option>}
            {field.options.map((o, i) => <option key={String(o.value)} value={i}>{o.title}</option>)}
          </select>
        );
      }
      case "multi": {
        const on = new Set(strings(value));
        return (
          <div role="group" aria-labelledby={`${id}-label`} aria-describedby={describedBy} className={`grid gap-2 text-sm ${field.options.length > 8 ? "grid-cols-[repeat(auto-fill,minmax(3.75rem,1fr))]" : "sm:grid-cols-2"}`}>
            {field.options.map((o) => {
              const v = String(o.value);
              // Saved in the options' order.
              const flip = () => onChange(field.options.map((x) => String(x.value)).filter((x) => (x === v ? !on.has(v) : on.has(x))));
              return <label key={v} className="flex items-center gap-2"><input type="checkbox" checked={on.has(v)} onChange={flip} /> {o.title}</label>;
            })}
          </div>
        );
      }
      case "tags":
        return <Tags id={id} tags={strings(value)} lower={Boolean(field.lower || field.email)} categories={isCategory(field) ? categories : undefined} onChange={onChange} describedBy={describedBy} />;
      case "secret":
        return <Secret id={id} value={value} onChange={onChange} aria={aria} />;
      case "rows":
        return <Rows field={field} value={value} onChange={onChange} categories={categories} id={id} />;
      default:
        return null;
    }
  }
}

/** A #rrggbb color: the browser's picker beside the code itself. */
function ColorInput({ id, label, value, onChange, aria }: { id: string; label: string; value: string; onChange: (v: unknown) => void; aria: object }) {
  return (
    <div className="flex max-w-56 items-center gap-2">
      <input type="color" aria-label={`Pick ${label.toLowerCase()}`} className="h-9 w-11 shrink-0 cursor-pointer rounded border border-line bg-surface p-1" value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#888888"} onChange={(e) => onChange(e.target.value)} />
      <input id={id} className="input font-mono" value={value} maxLength={7} placeholder="#rrggbb" onChange={(e) => onChange(e.target.value)} {...aria} />
    </div>
  );
}

/** HTML or CSS. Tab indents, as in a code editor; Esc then Tab moves on, so the keyboard isn't stuck here. */
function CodeInput({ id, rows = 12, value, onChange, aria }: { id: string; rows?: number; value: string; onChange: (v: unknown) => void; aria: object }) {
  const [leave, setLeave] = useState(false);
  return (
    <textarea
      id={id} rows={rows} spellCheck={false} wrap="off" className="input font-mono text-[13px] leading-relaxed" value={value} onChange={(e) => onChange(e.target.value)} {...aria}
      onBlur={() => setLeave(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") return setLeave(true);
        if (e.key !== "Tab" || e.shiftKey || leave) return;
        e.preventDefault();
        // Typed rather than set, so the browser's undo still works.
        document.execCommand("insertText", false, "  ");
      }}
    />
  );
}

function Suggestions({ id, options }: { id: string; options?: string[] }) {
  return options?.length ? <datalist id={id}>{options.map((c) => <option key={c} value={c} />)}</datalist> : null;
}

/** What someone else wrote, shown but not editable: contact messages. */
function ReadOnly({ field, value }: { field: Field; value: unknown }) {
  const text = typeof value === "string" ? value : "";
  let shown: React.ReactNode = text;
  if (field.type === "boolean") shown = value === true ? "Yes" : "No";
  else if (field.type === "datetime") shown = text && <LocalDate iso={text} time />;
  else if (field.type === "select") shown = field.options.find((o) => o.value === value)?.title ?? text;
  else if (field.name === "email" && text) shown = <a href={`mailto:${text}`} className="text-accent hover:underline">{text}</a>;
  else if (field.name === "phone" && text) shown = <a href={`tel:${text.replace(/[^\d+]/g, "")}`} className="text-accent hover:underline">{text}</a>;
  if (field.type === "text") return <p className="whitespace-pre-wrap break-words border-t border-line pt-4 text-sm leading-relaxed">{shown}</p>;
  if (!shown) return null;
  return (
    <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 text-sm">
      <dt className="text-muted">{field.title}</dt>
      <dd className="break-words">{shown}</dd>
    </dl>
  );
}

/** Lets the admin type freely ("1.", "") and only passes on numbers. */
function NumberInput({ id, value, onChange, step, min, max, aria }: { id: string; value: unknown; onChange: (v: unknown) => void; step: number | "any"; min?: number; max?: number; aria: object }) {
  const [text, setText] = useState(typeof value === "number" ? String(value) : "");
  const [last, setLast] = useState(value);
  // Changed from outside (after a save): show it.
  if (value !== last) {
    setLast(value);
    if (text.trim() === "" || Number(text) !== value) setText(typeof value === "number" ? String(value) : "");
  }
  return (
    <input
      id={id} type="number" inputMode="decimal" className="input max-w-40" step={step} min={min} max={max} value={text} {...aria}
      onChange={(e) => {
        setText(e.target.value);
        const n = e.target.value.trim() === "" ? null : Number(e.target.value);
        setLast(n);
        onChange(n);
      }}
    />
  );
}

function Tags({ id, tags, lower, categories, onChange, describedBy }: { id: string; tags: string[]; lower: boolean; categories?: string[]; onChange: (v: unknown) => void; describedBy?: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const parts = draft.split(/[,\n]/).map((x) => (lower ? x.trim().toLowerCase() : x.trim())).filter(Boolean);
    if (parts.length) onChange([...new Set([...tags, ...parts])]);
    setDraft("");
  };
  return (
    <div className="space-y-2">
      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {tags.map((t) => (
            <li key={t} className="inline-flex items-center gap-1.5 rounded bg-panel py-1 pl-2.5 pr-1 text-xs">
              {t}
              <button type="button" className="flex h-5 w-5 items-center justify-center rounded hover:bg-line" aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}><span className="icon-[lucide--x] h-3.5 w-3.5" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          id={id} className="input" autoComplete="off" value={draft} aria-labelledby={`${id}-label`} aria-describedby={describedBy} list={categories?.length ? `${id}-list` : undefined} placeholder="Type one and press Enter"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
          // Something typed but not added yet still counts when Save is clicked.
          onBlur={add}
        />
        <button type="button" className="btn-ghost" disabled={!draft.trim()} onClick={add}>Add</button>
        <Suggestions id={`${id}-list`} options={categories} />
      </div>
    </div>
  );
}

/**
 * A key or password. The server never sends a saved one back, only whether there is one:
 * leaving it alone keeps it, typing replaces it, Remove clears it.
 */
function Secret({ id, value, onChange, aria }: { id: string; value: unknown; onChange: (v: unknown) => void; aria: object }) {
  const [saved, setSaved] = useState(() => (isSecretMarker(value) ? value : { secretSaved: false }));
  if (isSecretMarker(value) && value !== saved) setSaved(value);
  const typing = typeof value === "string";
  if (saved.secretSaved && !typing) {
    const removing = value === null;
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">{removing ? "Will be removed when you save." : "Saved. Hidden for security."}</span>
        {removing ? (
          <button type="button" className="btn-ghost" onClick={() => onChange(saved)}>Keep the saved key</button>
        ) : (
          <>
            <button type="button" className="btn-ghost" onClick={() => onChange("")}>Replace</button>
            <button type="button" className="btn-ghost text-red-700" onClick={() => onChange(null)}>Remove</button>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <input id={id} type="password" autoComplete="off" className="input" value={typing ? value : ""} aria-labelledby={`${id}-label`} placeholder={saved.secretSaved ? "Paste the new key" : "Paste the key"} onChange={(e) => onChange(e.target.value)} {...aria} />
      {saved.secretSaved && <button type="button" className="btn-ghost" onClick={() => onChange(saved)}>Cancel</button>}
    </div>
  );
}

/** A list of small groups of fields: shipping restrictions, footer links. In the order shown. */
function Rows({ field, value, onChange, categories, id }: { field: Extract<Field, { type: "rows" }>; value: unknown; onChange: (v: unknown) => void; categories?: string[]; id: string }) {
  const rows = Array.isArray(value) ? (value as Values[]) : [];
  const swap = (i: number, j: number) => onChange(rows.map((r, k) => (k === i ? rows[j]! : k === j ? rows[i]! : r)));
  return (
    <div className="space-y-3">
      {rows.map((row, i) => (
        <div key={i} className="space-y-4 rounded border border-line p-3">
          <div className="flex items-start justify-between gap-3 text-sm">
            <strong className="min-w-0 break-words">{field.itemTitle(row)}</strong>
            <span className="flex shrink-0 items-center gap-2">
              {rows.length > 1 && (
                <>
                  <button type="button" className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-panel disabled:opacity-30" aria-label={`Move ${field.itemTitle(row)} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}><span className="icon-[lucide--arrow-up] h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" className="flex h-6 w-6 items-center justify-center rounded text-muted hover:bg-panel disabled:opacity-30" aria-label={`Move ${field.itemTitle(row)} down`} disabled={i === rows.length - 1} onClick={() => swap(i, i + 1)}><span className="icon-[lucide--arrow-down] h-4 w-4" aria-hidden="true" /></button>
                </>
              )}
              <button type="button" className="text-red-700 hover:underline" onClick={() => onChange(rows.filter((_, j) => j !== i))}>Remove</button>
            </span>
          </div>
          {field.fields.map((sub) => (
            <FieldInput key={sub.name} field={sub} prefix={`${id}-${i}-`} value={row[sub.name]} categories={categories} onChange={(v) => onChange(rows.map((r, j) => (j === i ? { ...r, [sub.name]: v } : r)))} />
          ))}
        </div>
      ))}
      {rows.length < (field.max ?? 100) && (
        <button type="button" className="btn-ghost" onClick={() => onChange([...rows, Object.fromEntries(field.fields.map((f) => [f.name, f.type === "multi" || f.type === "tags" || f.type === "rows" ? [] : null]))])}>
          <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> Add
        </button>
      )}
    </div>
  );
}
