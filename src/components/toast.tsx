"use client";

import { useEffect, useState } from "react";

/**
 * A pop-up message in the corner of the screen, for actions that redirect back with
 * ?notice= or ?error= and scroll somewhere the page-top message can't be seen.
 * Success messages close themselves; errors stay until closed. The query params are
 * removed from the address bar so a reload doesn't show the message again.
 */
export function Toast({ message, ok }: { message: string; ok: boolean }) {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete("notice");
    url.searchParams.delete("error");
    url.searchParams.delete("at");
    window.history.replaceState(window.history.state, "", url);
    if (!ok) return;
    const timer = setTimeout(() => setOpen(false), 5000);
    return () => clearTimeout(timer);
  }, [ok]);

  if (!open) return null;
  return (
    <div
      role={ok ? "status" : "alert"}
      className={`fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-2 rounded-md border px-3 py-2 text-sm shadow-lg ${
        ok ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-800"
      }`}
    >
      <span className={`mt-0.5 h-4 w-4 shrink-0 ${ok ? "icon-[lucide--circle-check]" : "icon-[lucide--circle-alert]"}`} aria-hidden="true" />
      <p className="flex-1">{message}</p>
      <button type="button" onClick={() => setOpen(false)} className="opacity-70 hover:opacity-100" aria-label="Close">
        <span className="icon-[lucide--x] h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
