"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FieldError } from "@/components/field-error";
import { useConfirm } from "@/components/confirm-dialog";
import { showToast } from "@/components/toaster";
import { fromLocalInput, toLocalInput, type PickItem, type PromotionRecord } from "@/lib/promotion-edit";
import { PromoCard, promoTiming } from "../../promotions/promo-card";
import { api, dataUrl, json } from "../_ui/api";
import { NOTHING_PICKED, nothingPicked, savedScope, ScopeSection } from "../_ui/scope-fields";

type Props = { id: string | null; initial: PromotionRecord | null; items: PickItem[] };
type Draft = { title: string; active: boolean; summary: string; imageUrl: string | null; startsAt: string; endsAt: string; percentOff: string; limited: boolean; brands: string[]; categories: string[]; skus: string[]; sortOrder: string };

const noop = () => () => {};

/** The editor. Waits for the browser: dates are edited in its time zone, which the server doesn't know. */
export function PromotionForm(props: Props) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return mounted ? <Editor {...props} /> : <p className="py-10 text-sm text-muted">Loading…</p>;
}

function Editor({ id, initial, items }: Props) {
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirm();
  const [start] = useState<Draft>(() => ({
    title: initial?.title ?? "",
    active: initial?.active ?? true,
    summary: initial?.summary ?? "",
    imageUrl: initial?.imageUrl ?? null,
    startsAt: toLocalInput(initial?.startsAt ?? null),
    endsAt: toLocalInput(initial?.endsAt ?? null),
    percentOff: initial?.percentOff ? String(initial.percentOff) : "",
    limited: Boolean(initial && (initial.brands.length || initial.categories.length || initial.skus.length)),
    brands: initial?.brands ?? [],
    categories: initial?.categories ?? [],
    skus: initial?.skus ?? [],
    sortOrder: String(initial?.sortOrder ?? 0),
  }));
  const [d, setD] = useState(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const saved = useRef(false);
  const dirty = JSON.stringify(d) !== JSON.stringify(start);

  const set = (patch: Partial<Draft>) => {
    setD((cur) => ({ ...cur, ...patch }));
    setError(null);
    setErrors((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !(k in patch) && !(k === "scope" && ["limited", "brands", "categories", "skus"].some((s) => s in patch)))));
  };

  // Closing or reloading the tab with unsaved changes asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty && !saved.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const scope = savedScope(d);
  const percent = Number(d.percentOff) || 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const found: Record<string, string> = {};
    if (!d.title.trim()) found.title = "Give the promotion a title.";
    if (d.percentOff.trim() && !(percent >= 1 && percent <= 90)) found.percentOff = "Enter a number from 1 to 90, or leave it blank.";
    if (d.startsAt && d.endsAt && Date.parse(d.endsAt) <= Date.parse(d.startsAt)) found.endsAt = "The end has to be after the start.";
    if (nothingPicked(d)) found.scope = NOTHING_PICKED;
    setErrors(found);
    if (Object.keys(found).length) return setError("Check the fields marked in red.");
    if (d.active && percent > 0 && !d.limited) {
      const ok = await confirm({ title: `Take ${percent}% off everything?`, body: "This promotion isn't limited to any products, so it discounts the whole catalog while it runs.", confirmLabel: "Save" });
      if (!ok) return;
    }
    setSaving(true);
    const values = {
      title: d.title, active: d.active, summary: d.summary, imageUrl: d.imageUrl,
      startsAt: fromLocalInput(d.startsAt), endsAt: fromLocalInput(d.endsAt),
      percentOff: d.percentOff.trim() || null, sortOrder: d.sortOrder.trim() || 0, ...scope,
    };
    const r = id
      ? await api(dataUrl("promotions", id), json("PUT", { values, baseUpdatedAt: initial?.updatedAt }))
      : await api(dataUrl("promotions"), json("POST", { values }));
    if (!r.ok) {
      setSaving(false);
      setErrors(r.errors ?? {});
      return setError(r.error);
    }
    saved.current = true;
    showToast(id ? "Promotion saved." : "Promotion created.");
    router.push("/admin/promotions");
    router.refresh();
  }

  const preview = {
    id: "preview", title: d.title.trim() || "Your title", summary: d.summary.trim() || undefined, imageUrl: d.imageUrl ?? undefined,
    startsAt: fromLocalInput(d.startsAt) ?? undefined, endsAt: fromLocalInput(d.endsAt) ?? undefined, percentOff: percent > 0 && percent <= 90 ? percent : 0, ...scope,
  };
  const timing = promoTiming(preview);
  const invalid = (name: string) => ({ "aria-invalid": Boolean(errors[name]), "aria-describedby": errors[name] ? `${name}-error` : undefined });

  return (
    <form onSubmit={save} noValidate className="space-y-6">
      {confirmDialog}
      <div>
        <Link href="/admin/promotions" className="inline-flex items-center gap-1 text-sm text-accent hover:underline">
          <span className="icon-[lucide--arrow-left] h-4 w-4" aria-hidden="true" /> All promotions
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{id ? "Edit promotion" : "New promotion"}</h1>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <section className="card rounded space-y-4">
            <div>
              <label className="label" htmlFor="title">Title</label>
              <input className="input" id="title" value={d.title} maxLength={80} required placeholder="e.g. Spring suppressor sale" onChange={(e) => set({ title: e.target.value })} {...invalid("title")} />
              <FieldError id="title-error">{errors.title}</FieldError>
            </div>
            <div>
              <label className="label" htmlFor="summary">Short description <span className="font-normal text-muted">(optional)</span></label>
              <textarea className="input" id="summary" rows={3} maxLength={400} value={d.summary} onChange={(e) => set({ summary: e.target.value })} {...invalid("summary")} />
              <FieldError id="summary-error">{errors.summary}</FieldError>
            </div>
            <BannerField url={d.imageUrl} onChange={(imageUrl) => set({ imageUrl })} busy={uploading} setBusy={setUploading} saveError={errors.imageUrl} />
          </section>

          <section className="card rounded space-y-4">
            <h2 className="font-semibold">Discount</h2>
            <div>
              <label className="label" htmlFor="percentOff">Take this % off automatically <span className="font-normal text-muted">(optional)</span></label>
              <div className="flex items-center gap-2">
                <input className="input w-28" id="percentOff" type="number" inputMode="decimal" min={1} max={90} step="any" value={d.percentOff} onChange={(e) => set({ percentOff: e.target.value })} {...invalid("percentOff")} />
                <span className="text-muted">%</span>
              </div>
              <FieldError id="percentOff-error">{errors.percentOff}</FieldError>
              <p className="mt-1 text-xs text-muted">Comes off the dealer price while the promotion runs. Leave blank to only advertise it, without changing prices.</p>
            </div>
          </section>

          <section className="card rounded space-y-4">
            <h2 className="font-semibold">What it covers</h2>
            <ScopeSection scope={d} set={set} items={items} error={errors.scope} />
          </section>

          <section className="card rounded space-y-4">
            <h2 className="font-semibold">When it runs</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="startsAt">Starts</label>
                <input className="input" id="startsAt" type="datetime-local" value={d.startsAt} onChange={(e) => set({ startsAt: e.target.value })} {...invalid("startsAt")} />
                <FieldError id="startsAt-error">{errors.startsAt}</FieldError>
                <p className="mt-1 text-xs text-muted">Blank starts it right away.</p>
              </div>
              <div>
                <label className="label" htmlFor="endsAt">Ends</label>
                <input className="input" id="endsAt" type="datetime-local" min={d.startsAt || undefined} value={d.endsAt} onChange={(e) => set({ endsAt: e.target.value })} {...invalid("endsAt")} />
                <FieldError id="endsAt-error">{errors.endsAt}</FieldError>
                <p className="mt-1 text-xs text-muted">Blank runs until you turn it off.</p>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="sortOrder">Position</label>
              <input className="input w-28" id="sortOrder" type="number" step={1} value={d.sortOrder} onChange={(e) => set({ sortOrder: e.target.value })} {...invalid("sortOrder")} />
              <FieldError id="sortOrder-error">{errors.sortOrder}</FieldError>
              <p className="mt-1 text-xs text-muted">Lower numbers show first on the Promotions page.</p>
            </div>
          </section>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-12">
          <div className="card rounded space-y-4">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={d.active} onChange={(e) => set({ active: e.target.checked })} /> Turned on
            </label>
            {!d.active && <p className="text-xs text-muted">Dealers won&apos;t see it until you turn it on.</p>}
            {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
            <div className="flex gap-2">
              <button className="btn-accent flex-1" disabled={saving || uploading}>{saving ? "Saving…" : uploading ? "Uploading image…" : id ? "Save changes" : "Create promotion"}</button>
              <Link href="/admin/promotions" className="btn-ghost">Cancel</Link>
            </div>
          </div>
          <div>
            <h2 className="mb-2 text-sm font-medium text-muted">Preview</h2>
            {/* Exactly the card dealers get. Inert: its button would leave the page. */}
            <div inert>
              <PromoCard promo={preview} timingLabel={timing.label} urgent={timing.urgent} upcoming={!timing.running} index={0} />
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}

const MAX_UPLOAD = 4 * 1024 * 1024;

/** Photos straight off a phone or camera are over the upload limit: shrink those to banner size first. */
async function fitForUpload(file: File): Promise<File> {
  if (file.size <= MAX_UPLOAD) return file;
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
}

function BannerField({ url, onChange, busy, setBusy, saveError }: { url: string | null; onChange: (url: string | null) => void; busy: boolean; setBusy: (b: boolean) => void; saveError?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", await fitForUpload(file));
      const r = await api<{ url: string }>("/api/admin/promotion-image", { method: "POST", body });
      if (r.ok) onChange(r.data.url);
      else setError(r.error);
    } catch {
      setError("That image couldn't be read. Use a JPG, PNG or WebP.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="label">Banner image <span className="font-normal text-muted">(optional)</span></p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => input.current?.click()}>
          <span className={`${busy ? "icon-[lucide--loader-circle] animate-spin" : "icon-[lucide--image-up]"} h-4 w-4`} aria-hidden="true" /> {busy ? "Uploading…" : url ? "Replace image" : "Upload image"}
        </button>
        {url && !busy && <button type="button" className="btn-ghost text-red-700" onClick={() => onChange(null)}>Remove</button>}
        <span className="text-xs text-muted">Wide photos work best. JPG, PNG or WebP.</span>
      </div>
      <input
        ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Banner image"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void upload(f);
        }}
      />
      <FieldError id="imageUrl-error">{error ?? saveError}</FieldError>
    </div>
  );
}
