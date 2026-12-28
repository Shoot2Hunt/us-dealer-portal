"use client";

import { useEffect, useRef, useState } from "react";
import { FieldError } from "@/components/field-error";
import type { MediaItem } from "@/lib/media-shared";
import { api } from "./api";
import { useFormContext } from "./form-context";

const MAX_UPLOAD = 4 * 1024 * 1024;
export const IMAGE_TYPES = "image/jpeg,image/png,image/webp";
/** A small version from Sanity's image CDN. */
export const thumb = (url: string, w: number) => `${url}?w=${w}&fit=max&auto=format`;

/** Photos straight off a phone or camera are over the upload limit: shrink those first. */
async function fitForUpload(file: File): Promise<File> {
  if (file.size <= MAX_UPLOAD) return file;
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  // WebP keeps a logo's see-through background; JPEG would turn it black.
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + (blob.type === "image/webp" ? ".webp" : ".png"), { type: blob.type }) : file;
}

/** Upload one image to the media library. */
export async function uploadImage(file: File): Promise<{ ok: true; item: MediaItem } | { ok: false; error: string }> {
  try {
    const body = new FormData();
    body.set("file", await fitForUpload(file));
    const r = await api<{ item: MediaItem }>("/api/admin/media", { method: "POST", body });
    return r.ok ? { ok: true, item: r.data.item } : { ok: false, error: r.error };
  } catch {
    return { ok: false, error: "That image couldn't be read. Use a JPG, PNG or WebP." };
  }
}

/** An image: upload a new one or pick one from the media library. The value is its address. */
export function ImageField({ id, label, url, onChange, onBusy, error: saveError, describedBy }: { id: string; label: string; url: string | null; onChange: (url: string | null) => void; onBusy?: (busy: boolean) => void; error?: string; describedBy?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { uploading } = useFormContext();

  async function upload(file: File) {
    setBusy(true);
    onBusy?.(true);
    uploading(1);
    setError(null);
    const r = await uploadImage(file);
    if (r.ok) onChange(r.item.url);
    else setError(r.error);
    setBusy(false);
    onBusy?.(false);
    uploading(-1);
  }

  return (
    <div role="group" aria-label={label} aria-describedby={describedBy}>
      {url && (
        // Checkered, so light logos show up too.
        <div className="mb-2 inline-block max-w-full rounded border border-line bg-[repeating-conic-gradient(#d4d7dc_0_25%,#f1f2f4_0_50%)] bg-[length:16px_16px] p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={thumb(url, 640)} alt="" className="max-h-36 max-w-full object-contain" />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => input.current?.click()}>
          <span className={`${busy ? "icon-[lucide--loader-circle] animate-spin" : "icon-[lucide--image-up]"} h-4 w-4`} aria-hidden="true" /> {busy ? "Uploading…" : url ? "Upload another" : "Upload image"}
        </button>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => setPicking(true)}>Choose from media</button>
        {url && !busy && <button type="button" className="btn-ghost text-red-700" onClick={() => onChange(null)}>Remove</button>}
      </div>
      <input
        ref={input} type="file" accept={IMAGE_TYPES} hidden aria-label={`Upload ${label.toLowerCase()}`}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void upload(f);
        }}
      />
      <FieldError id={`${id}-error`}>{error ?? saveError}</FieldError>
      {picking && (
        <MediaPicker
          onClose={() => setPicking(false)}
          onPick={(item) => {
            setPicking(false);
            setError(null);
            onChange(item.url);
          }}
        />
      )}
    </div>
  );
}

/** Loads the library a page at a time. `setItems` lets a page show uploads and deletions right away. */
export function useMedia(q: string) {
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const r = await api<{ items: MediaItem[]; more: boolean }>(`/api/admin/media?${new URLSearchParams({ page: String(page), q })}`, {});
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setError(null);
      setMore(r.data.more);
      setItems((cur) => (page === 1 ? r.data.items : [...(cur ?? []), ...r.data.items.filter((i) => !cur?.some((c) => c.id === i.id))]));
    }, q ? 250 : 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [page, q]);
  return { items, setItems, more, error, loadMore: () => setPage((p) => p + 1), restart: () => setPage(1) };
}

export function MediaGrid({ media, onPick, empty }: { media: ReturnType<typeof useMedia>; onPick: (item: MediaItem) => void; empty: string }) {
  if (media.error) return <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-800">{media.error}</p>;
  if (!media.items) return <p className="py-10 text-center text-sm text-muted">Loading…</p>;
  if (!media.items.length) return <p className="py-10 text-center text-sm text-muted">{empty}</p>;
  return (
    <>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
        {media.items.map((m) => (
          <li key={m.id}>
            <button type="button" className="group block w-full text-left" onClick={() => onPick(m)}>
              <span className="flex aspect-square items-center justify-center overflow-hidden rounded border border-line bg-[repeating-conic-gradient(#d4d7dc_0_25%,#f1f2f4_0_50%)] bg-[length:16px_16px] group-hover:border-accent group-focus-visible:border-accent">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={thumb(m.url, 320)} alt="" loading="lazy" className="h-full w-full object-contain" />
              </span>
              <span className="mt-1 block truncate text-xs text-muted" title={m.name}>{m.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {media.more && <div className="mt-4 text-center"><button type="button" className="btn-ghost" onClick={media.loadMore}>Load more</button></div>}
    </>
  );
}

/** The frame both media pop-ups use. */
export function MediaDialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === e.currentTarget && onClose()} className="m-auto w-[calc(100%-2rem)] max-w-4xl rounded border border-line bg-surface p-0 text-fg shadow-xl backdrop:bg-black/40">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="min-w-0 truncate font-semibold">{title}</h2>
        <button type="button" className="flex h-8 w-8 shrink-0 items-center justify-center rounded hover:bg-panel" aria-label="Close" onClick={onClose}><span className="icon-[lucide--x] h-4 w-4" aria-hidden="true" /></button>
      </div>
      <div className="max-h-[70dvh] overflow-y-auto p-4">{children}</div>
    </dialog>
  );
}

function MediaPicker({ onPick, onClose }: { onPick: (item: MediaItem) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const media = useMedia(q);
  return (
    <MediaDialog title="Choose an image" onClose={onClose}>
      <input
        type="search" className="input mb-4 max-w-64" placeholder="Search file names" aria-label="Search file names" value={q}
        // Enter would save the form behind this.
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        onChange={(e) => {
          media.restart();
          setQ(e.target.value.trimStart());
        }}
      />
      <MediaGrid media={media} onPick={onPick} empty={q ? "Nothing matches." : "No images yet. Upload one instead."} />
    </MediaDialog>
  );
}
