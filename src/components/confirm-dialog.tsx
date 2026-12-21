"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

export type ConfirmOptions = {
  title: string;
  /** Paragraphs or any content under the title. */
  body?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" for destructive actions (red button). */
  tone?: "default" | "danger";
  /** An Iconify class for the title, e.g. "icon-[lucide--check]". */
  icon?: string;
};

/**
 * The portal's own "Are you sure?" pop-up, in place of the browser's window.confirm.
 *
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (await confirm({ title: "Approve order #12?" })) …
 *   return <>…{confirmDialog}</>;
 */
export function useConfirm(): [(opts: ConfirmOptions) => Promise<boolean>, React.ReactNode] {
  const [pending, setPending] = useState<{ opts: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  const confirm = useCallback((opts: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ opts, resolve })), []);
  const dialog = pending ? (
    <ConfirmDialog
      {...pending.opts}
      onClose={(ok) => {
        pending.resolve(ok);
        setPending(null);
      }}
    />
  ) : null;
  return [confirm, dialog];
}

function ConfirmDialog({ title, body, confirmLabel = "Confirm", cancelLabel = "Cancel", tone = "default", icon, onClose }: ConfirmOptions & { onClose: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const close = (ok: boolean) => {
    ref.current?.close();
    onClose(ok);
  };
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Esc or clicking outside: same as Cancel.
      onCancel={(e) => {
        e.preventDefault();
        close(false);
      }}
      onClick={(e) => e.target === e.currentTarget && close(false)}
      className="m-auto w-[calc(100%-2rem)] max-w-md animate-fade-up rounded-lg border border-line bg-surface p-0 text-fg shadow-xl backdrop:bg-black/40"
    >
      <div className="space-y-4 p-5 text-sm">
        <h2 id={titleId} className="flex items-center gap-2 text-base font-semibold">
          {icon && <span className={`${icon} h-5 w-5 ${tone === "danger" ? "text-red-600" : "text-accent"}`} aria-hidden="true" />}
          {title}
        </h2>
        {body && <div className="space-y-2 text-muted">{body}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => close(false)}>{cancelLabel}</button>
          <button
            type="button"
            autoFocus
            className={tone === "danger" ? "btn bg-red-600 text-white hover:bg-red-700" : "btn-accent"}
            onClick={() => close(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
