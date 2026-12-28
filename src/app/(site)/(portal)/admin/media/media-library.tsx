"use client";

import { useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/confirm-dialog";
import { showToast } from "@/components/toaster";
import type { MediaItem } from "@/lib/media-shared";
import { api } from "../_ui/api";
import { IMAGE_TYPES, MediaDialog, MediaGrid, thumb, uploadImage, useMedia } from "../_ui/image-field";
import { LocalDate } from "../_ui/local-date";

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function MediaLibrary() {
  const [q, setQ] = useState("");
  const media = useMedia(q);
  const [open, setOpen] = useState<MediaItem | null>(null);
  const [left, setLeft] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  async function upload(files: File[]) {
    setLeft(files.length);
    const failed: string[] = [];
    // One at a time: each can be a few megabytes.
    for (const file of files) {
      const r = await uploadImage(file);
      if (r.ok) media.setItems((cur) => [r.item, ...(cur ?? []).filter((i) => i.id !== r.item.id)]);
      else failed.push(`${file.name}: ${r.error}`);
      setLeft((n) => n - 1);
    }
    const done = files.length - failed.length;
    if (failed.length) showToast(failed.length === 1 ? failed[0]! : `${failed.length} images couldn't be uploaded. ${failed[0]}`, { ok: false });
    else showToast(`Uploaded ${done} image${done === 1 ? "" : "s"}.`);
  }

  return (
    <div
      className="space-y-4 rounded border border-line bg-surface p-4"
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        const files = [...e.dataTransfer.files];
        if (!files.length) return;
        e.preventDefault();
        if (!left) void upload(files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn-accent" disabled={left > 0} onClick={() => input.current?.click()}>
            <span className={`${left ? "icon-[lucide--loader-circle] animate-spin" : "icon-[lucide--image-up]"} h-4 w-4`} aria-hidden="true" /> {left ? `Uploading, ${left} left…` : "Upload images"}
          </button>
          <span className="text-xs text-muted">Or drop them here. JPG, PNG or WebP.</span>
        </div>
        <input
          type="search" className="input w-52 py-1.5" placeholder="Search file names" aria-label="Search file names" value={q}
          onChange={(e) => {
            media.restart();
            setQ(e.target.value.trimStart());
          }}
        />
      </div>
      <input
        ref={input} type="file" accept={IMAGE_TYPES} multiple hidden aria-label="Upload images"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = "";
          if (files.length) void upload(files);
        }}
      />
      <MediaGrid media={media} onPick={setOpen} empty={q ? "Nothing matches." : "No images yet."} />
      {open && (
        <Details
          key={open.id} item={open} onClose={() => setOpen(null)}
          onDeleted={() => {
            media.setItems((cur) => (cur ?? []).filter((i) => i.id !== open.id));
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

function Details({ item, onClose, onDeleted }: { item: MediaItem; onClose: () => void; onDeleted: () => void }) {
  const [confirm, confirmDialog] = useConfirm();
  const [uses, setUses] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api<{ uses: string[] }>(`/api/admin/media?uses=${encodeURIComponent(item.id)}`, {}).then((r) => (r.ok ? setUses(r.data.uses) : setError(r.error)));
  }, [item.id]);

  async function remove() {
    if (!(await confirm({ title: "Delete this image for good?", body: "Images don't go to Trash, so this can't be undone.", confirmLabel: "Delete image", tone: "danger", icon: "icon-[lucide--trash-2]" }))) return;
    setBusy(true);
    const r = await api(`/api/admin/media?id=${encodeURIComponent(item.id)}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    showToast("Image deleted.");
    onDeleted();
  }

  return (
    <MediaDialog title={item.name} onClose={onClose}>
      {confirmDialog}
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex items-center justify-center rounded border border-line bg-[repeating-conic-gradient(#d4d7dc_0_25%,#f1f2f4_0_50%)] bg-[length:16px_16px] p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={thumb(item.url, 1200)} alt="" className="max-h-[50dvh] max-w-full object-contain" />
        </div>
        <div className="space-y-4 text-sm">
          <dl className="space-y-1">
            <div><dt className="inline text-muted">Uploaded</dt> <dd className="inline"><LocalDate iso={item.uploadedAt} /></dd></div>
            <div><dt className="inline text-muted">Size</dt> <dd className="inline">{item.width} × {item.height}, {size(item.size)}</dd></div>
          </dl>
          <div>
            <label htmlFor="media-url" className="label">Address</label>
            <input id="media-url" className="input" readOnly value={item.url} onFocus={(e) => e.target.select()} />
            <button
              type="button" className="btn-ghost mt-2"
              onClick={() => navigator.clipboard.writeText(item.url).then(() => showToast("Address copied."), () => showToast("Couldn't copy. Select the address and copy it.", { ok: false }))}
            >
              Copy address
            </button>
          </div>
          <div>
            <p className="font-medium">Used in</p>
            <p className="text-muted">{uses ? (uses.length ? uses.join(", ") : "Nothing") : error ? "Unknown" : "Checking…"}</p>
          </div>
          {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-red-800">{error}</p>}
          {uses && !uses.length && <button type="button" className="text-red-700 hover:underline" disabled={busy} onClick={remove}>Delete image</button>}
        </div>
      </div>
    </MediaDialog>
  );
}
