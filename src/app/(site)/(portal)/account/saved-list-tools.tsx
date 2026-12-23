"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createSavedList, deleteSavedList, renameSavedList } from "@/lib/saved-actions";
import type { SavedList } from "@/lib/saved-items";
import { useConfirm } from "@/components/confirm-dialog";

/** "Create a list" under the lists: name it, then open it. */
export function NewListButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-accent hover:bg-panel">
        <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> Create a wishlist
      </button>
    );
  }
  return (
    <form
      className="space-y-2 px-1"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const r = await createSavedList(name);
          if ("error" in r) return setError(r.error);
          setOpen(false);
          setName("");
          router.push(`/account?tab=saved&list=${r.id}`);
        });
      }}
    >
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Wishlist name" aria-label="New wishlist name" className="input py-1.5 text-sm" />
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button className="btn-accent flex-1 py-1 text-sm" disabled={pending || !name.trim()}>Create</button>
        <button type="button" className="btn-ghost py-1 text-sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** The ⋯ button by a list's name: rename or delete it (not the default list). */
export function ListMenu({ list }: { list: SavedList }) {
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirm();
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(list.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (renaming) {
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            const r = await renameSavedList(list.id, name);
            if (r.error) return setError(r.error);
            setRenaming(false);
          });
        }}
      >
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Wishlist name" className="input w-52 py-1.5 text-sm" />
        <button className="btn-accent py-1.5 text-sm" disabled={pending || !name.trim()}>Save</button>
        <button type="button" className="btn-ghost py-1.5 text-sm" onClick={() => { setRenaming(false); setName(list.name); }}>Cancel</button>
        {error && <p role="alert" className="w-full text-xs text-red-700">{error}</p>}
      </form>
    );
  }

  const item = "flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-panel";
  return (
    <div ref={root} className="relative">
      {confirmDialog}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex h-9 w-11 items-center justify-center rounded-full border border-line hover:bg-panel"
      >
        <span className="icon-[lucide--ellipsis] h-5 w-5" aria-hidden="true" />
        <span className="sr-only">Wishlist options</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-44 animate-pop-in overflow-hidden rounded-lg border border-line bg-surface py-1 text-sm shadow-lg">
          <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); setRenaming(true); }}>
            <span className="icon-[lucide--pencil] h-4 w-4 text-muted" aria-hidden="true" /> Rename wishlist
          </button>
          <button
            role="menuitem"
            type="button"
            className={`${item} text-red-600`}
            disabled={pending}
            onClick={async () => {
              setOpen(false);
              const ok = await confirm({ title: `Delete “${list.name}”?`, body: "Its items are removed from this wishlist. Products saved in other wishlists stay there.", confirmLabel: "Delete wishlist", tone: "danger" });
              if (!ok) return;
              startTransition(async () => {
                await deleteSavedList(list.id);
                router.push("/account?tab=saved");
              });
            }}
          >
            <span className="icon-[lucide--trash-2] h-4 w-4" aria-hidden="true" /> Delete wishlist
          </button>
        </div>
      )}
    </div>
  );
}
