"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "@/components/confirm-dialog";
import { showToast } from "@/components/toaster";
import { cleanValues, COLLECTIONS, type CollectionDef, type CollectionKey, type Field, type Section, type Values } from "@/lib/admin-data/defs";
import { SITE_PATHS, slugify, type LinkPage } from "@/lib/admin-data/content-defs";
import { isScheduled } from "@/lib/admin-data/list-view";
import type { SaveMode } from "@/lib/admin-data/save-mode";
import type { PickItem } from "@/lib/promotion-edit";
import { TRASH_DAYS } from "@/lib/trash-shared";
import { api, dataUrl, json } from "./api";
import { FieldInput } from "./field-input";
import { FormProvider } from "./form-context";
import { HtmlPreview } from "./html-preview";
import { LocalDate, useMounted } from "./local-date";
import { Box } from "./page-head";
import { PricePreview, ProductPicker, useLinkedProduct } from "./product-picker";
import { NOTHING_PICKED, nothingPicked, savedScope, ScopeSection, type Scope } from "./scope-fields";

type Props = {
  collection: CollectionKey;
  /** null: a new record. Settings pages leave it out. */
  id?: string | null;
  initial: Values;
  /** The list this record belongs to, to go back to after creating or deleting. */
  base?: string;
  /** Products, for picking what a discount code covers. */
  items?: PickItem[];
  /** Product categories, for suggestions and for menus and buttons to link to. */
  categories?: string[];
  /** Published pages, for menus and buttons to link to. */
  pages?: LinkPage[];
  /** Title for the first untitled box, instead of the kind of record. */
  heading?: string;
  /** Shown under the first box. It sits inside this form, so it can't hold a form of its own. */
  children?: React.ReactNode;
};

/** Waits for the browser: dates are edited in its time zone, which the server doesn't know. */
export function RecordForm(props: Props) {
  return useMounted() ? <Editor {...props} /> : <p className="py-10 text-sm text-muted">Loading…</p>;
}

const NO_PAGES: LinkPage[] = [];
const NO_CATEGORIES: string[] = [];
const SCOPE = ["brands", "categories", "skus"];
const isScope = (s: Section) => s.fields.every((f) => SCOPE.includes(f.name));
const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

function Editor({ collection, id, initial, base, items = [], categories, pages = NO_PAGES, heading, children }: Props) {
  const router = useRouter();
  const def: CollectionDef = COLLECTIONS[collection];
  const settings = def.kind === "singleton";
  const [confirm, confirmDialog] = useConfirm();
  const [start, setStart] = useState(initial);
  const [v, setV] = useState(initial);
  const [limited, setLimited] = useState(() => SCOPE.some((k) => list(initial[k]).length > 0));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState(0);
  // Goes up when a draft is thrown away, so editors that keep their own copy start over.
  const [reset, setReset] = useState(0);
  const context = useMemo(() => ({ pages, categories: categories ?? NO_CATEGORIES, uploading: (by: 1 | -1) => setUploads((n) => n + by) }), [pages, categories]);
  const leaving = useRef(false);
  const linked = useLinkedProduct(collection === "productSettings" ? v : {});
  const dirty = JSON.stringify(v) !== JSON.stringify(start);

  // Replying to a message can change its status: show that, keeping anything not saved here yet.
  const [seen, setSeen] = useState(initial);
  if (collection === "contactMessages" && initial !== seen) {
    setSeen(initial);
    const edited = (k: string) => JSON.stringify(v[k]) !== JSON.stringify(start[k]);
    // Someone else changed the notes being edited here: saving says so, rather than undoing theirs.
    const clash = edited("internalNotes") && initial.internalNotes !== start.internalNotes;
    if (String(initial.updatedAt ?? "") > String(start.updatedAt ?? "") && !clash) {
      setStart(initial);
      setV({ ...initial, ...Object.fromEntries(Object.entries(v).filter(([k]) => edited(k))) });
    }
  }

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty && !leaving.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const patch = (p: Values, clears: string[] = []) => {
    setV((cur) => {
      const next = { ...cur, ...p };
      // A new page or blog post's address follows its title until someone types their own.
      if (def.drafts && id === null && typeof p.title === "string" && (cur.slug ?? "") === slugify(String(cur.title ?? ""))) next.slug = slugify(p.title);
      return next;
    });
    setError(null);
    setErrors((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !(k in p) && !clears.includes(k))));
  };
  const scope: Scope = { limited, brands: list(v.brands), categories: list(v.categories), skus: list(v.skus) };
  const setScope = ({ limited: l, ...rest }: Partial<Scope>) => {
    if (l !== undefined) setLimited(l);
    patch(rest, ["scope"]);
  };
  const hasScope = def.sections.some(isScope);

  async function save(e?: React.FormEvent, mode: SaveMode = "publish") {
    e?.preventDefault();
    if (busy || uploads) return;
    const values: Values = { ...v, ...(hasScope ? savedScope(scope) : {}) };
    // The same checks the server runs, so mistakes show without a round trip.
    const found = { ...cleanValues(def, values, start).errors, ...(hasScope && nothingPicked(scope) ? { scope: NOTHING_PICKED } : {}) };
    setErrors(found);
    if (Object.keys(found).length) return setError("Check the fields marked in red.");
    setError(null);
    if (collection === "pluginSettings" && values.maintenanceEnabled === true && start.maintenanceEnabled !== true) {
      const ok = await confirm({ title: "Turn on maintenance mode?", body: "Dealers can't see the portal or place orders until you turn it off again. Admins can still use everything.", confirmLabel: "Turn on", tone: "danger", icon: "icon-[lucide--wrench]" });
      if (!ok) return;
    }
    await send(values, mode);
  }

  async function discard() {
    if (await confirm({ title: "Discard the draft?", body: `The unpublished changes are deleted, and this goes back to what dealers see now.`, confirmLabel: "Discard draft", tone: "danger", icon: "icon-[lucide--undo-2]" })) await send({}, "discard");
  }

  async function unpublish() {
    if (await confirm({ title: `Unpublish this ${def.singular.toLowerCase()}?`, body: "Dealers can't open it until you publish it again. It's kept as a draft, with the changes on this screen.", confirmLabel: "Unpublish", icon: "icon-[lucide--eye-off]" })) await save(undefined, "unpublish");
  }

  async function send(values: Values, mode: SaveMode) {
    setBusy(true);
    const body = { values, baseUpdatedAt: start.updatedAt, mode };
    const r = await api<{ id: string; record: Values }>(id === null ? dataUrl(collection) : dataUrl(collection, id), json(id === null ? "POST" : "PUT", body));
    setBusy(false);
    if (!r.ok) {
      setErrors(r.errors ?? {});
      setStale(r.status === 409);
      return setError(r.error);
    }
    showToast(mode === "draft" ? "Draft saved." : mode === "discard" ? "Draft discarded." : mode === "unpublish" ? "Unpublished. It's now a draft." : def.drafts ? `${def.singular} ${isScheduled(r.data.record) ? "scheduled" : "published"}.` : `${def.singular} ${id === null ? "created" : "saved"}.`);
    if (id === null && base) {
      leaving.current = true;
      // A page usually takes a few more edits; other things go back to the list.
      router.push(def.drafts ? `${base}/${encodeURIComponent(r.data.id)}` : base);
    } else {
      if (mode === "discard") setReset((n) => n + 1);
      setStart(r.data.record);
      setV(r.data.record);
    }
    router.refresh();
  }

  async function trash() {
    if (!id || !base) return;
    const ok = await confirm({ title: `Move this ${def.singular.toLowerCase()} to Trash?`, body: `You can restore it from Trash for ${TRASH_DAYS} days.`, confirmLabel: "Move to Trash", tone: "danger", icon: "icon-[lucide--trash-2]" });
    if (!ok) return;
    setBusy(true);
    const r = await api(dataUrl(collection, id), { method: "DELETE" });
    if (!r.ok) {
      setBusy(false);
      return setError(r.error);
    }
    leaving.current = true;
    showToast("Moved to Trash.");
    router.push(base);
    router.refresh();
  }

  const shown = (f: Field) => !f.hidden?.(v);
  const field = (f: Field) =>
    f.type === "productPicker" ? (
      <div key={f.name} className="sm:col-span-2">
        <ProductPicker values={v} linked={linked} onPatch={(p) => patch(p, ["product"])} error={errors.product} />
      </div>
    ) : (
      <div key={f.name} className={f.half || settings ? "" : "sm:col-span-2"}>
        <FieldInput key={reset} field={f} values={v} side={settings} value={v[f.name]} error={errors[f.name]} categories={categories} onChange={(x) => patch({ [f.name]: x })} after={f.type === "number" && f.ui === "dealerPrice" ? <PricePreview values={v} linked={linked} /> : undefined} />
      </div>
    );
  // What someone wrote comes before what we note about it.
  const sections = [...def.sections].sort((a, b) => Number(b.fields.every((f) => f.readOnly)) - Number(a.fields.every((f) => f.readOnly)));

  const message = error && (
    <div role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-800">
      {error}
      {stale && (
        <button
          type="button" className="mt-1 block font-medium underline"
          onClick={() => {
            leaving.current = true;
            window.location.reload();
          }}
        >
          Reload this page
        </button>
      )}
    </div>
  );
  const draft = start.draft === true, published = start.published === true;
  const button = <button className="btn-accent" disabled={busy || uploads > 0}>{busy ? "Saving…" : uploads ? "Uploading…" : def.drafts ? (published && !draft ? "Update" : "Publish") : id === null ? `Create ${def.singular.toLowerCase()}` : "Save changes"}</button>;

  // Drafts of anything but pages and blog posts come from Studio.
  const draftNote = draft && (
    <div className="space-y-1 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p>{!published ? "This is a draft: dealers can't see it yet." : def.drafts ? "This has unpublished changes. Dealers still see the published version." : "This has unpublished changes from Studio, shown here. Saving publishes them."}</p>
      {published && <button type="button" className="font-medium underline" disabled={busy} onClick={discard}>Discard draft</button>}
    </div>
  );

  const body = sections.map((s, i) => {
    const visible = s.fields.filter(shown);
    // A message's text goes under the details about who sent it.
    const fields = [...visible.filter((f) => !(f.readOnly && f.type === "text")), ...visible.filter((f) => f.readOnly && f.type === "text")];
    if (!fields.length) return null;
    return (
      <Box key={s.title ?? i} title={s.title ?? heading ?? (settings ? undefined : def.singular)} description={isScope(s) ? undefined : s.description}>
        {isScope(s) ? <ScopeSection scope={scope} set={setScope} items={items} error={errors.scope} /> : settings ? fields.map(field) : def.drafts && v.format === "html" && fields.some((f) => f.name === "html") ? (
          <div className="grid items-start gap-5 2xl:grid-cols-2">
            <div className="min-w-0 space-y-5">{fields.map(field)}</div>
            <div className="min-w-0 2xl:sticky 2xl:top-12"><HtmlPreview html={String(v.html ?? "")} css={String(v.css ?? "")} /></div>
          </div>
        ) : <div className={`grid gap-x-4 sm:grid-cols-2 ${fields.every((f) => f.readOnly) ? "gap-y-2.5" : "gap-y-5"}`}>{fields.map(field)}</div>}
      </Box>
    );
  });

  if (settings) {
    return (
      <form onSubmit={save} noValidate className="max-w-4xl space-y-5">
        {confirmDialog}
        {draftNote}
        <FormProvider value={context}>{body}</FormProvider>
        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t border-line bg-panel px-1 py-3">
          {button}
          <span className="text-sm text-muted">{dirty ? "You have unsaved changes." : typeof start.updatedAt === "string" ? <>Last saved <LocalDate iso={start.updatedAt} time /></> : null}</span>
          {message && <div className="basis-full">{message}</div>}
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={save} noValidate className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
      {confirmDialog}
      <div className="min-w-0 space-y-5"><FormProvider value={context}>{body[0]}{children}{body.slice(1)}</FormProvider></div>
      <aside className="xl:sticky xl:top-12">
        <Box title={def.drafts ? "Publish" : id === null ? "Create" : "Save"}>
          {typeof start.updatedAt === "string" && <p className="text-xs text-muted">Last saved <LocalDate iso={start.updatedAt} time /></p>}
          {draftNote}
          {isScheduled(start) && <p className="text-sm text-muted">Scheduled: dealers see it from <LocalDate iso={String(start.publishedAt)} time />.</p>}
          {message}
          {def.drafts ? (
            <>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {/* Dealers see no difference until it's published. */}
                <button type="button" className="btn-ghost py-2" disabled={busy || uploads > 0} onClick={() => save(undefined, "draft")}>Save draft</button>
                {button}
              </div>
              {id && (
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
                  {(draft || isScheduled(start)) && <a href={`/preview/${collection}/${encodeURIComponent(id)}`} target="_blank" rel="noopener" className="text-accent hover:underline" title="The last saved version, as dealers would see it">Preview</a>}
                  {published && !draft && !isScheduled(start) && typeof start.slug === "string" && <a href={`${SITE_PATHS[collection]}${start.slug}`} target="_blank" rel="noopener" className="text-accent hover:underline">View {collection === "post" ? "post" : "page"}</a>}
                  {published && <button type="button" className="text-muted hover:underline" disabled={busy} onClick={unpublish}>Unpublish</button>}
                  {base && def.canDelete && <button type="button" className="text-red-700 hover:underline" disabled={busy} onClick={trash}>Move to Trash</button>}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {button}
              {id && base && def.canDelete && <button type="button" className="text-sm text-red-700 hover:underline" disabled={busy} onClick={trash}>Move to Trash</button>}
            </div>
          )}
        </Box>
      </aside>
    </form>
  );
}
