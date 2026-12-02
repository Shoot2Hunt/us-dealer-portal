"use client";

import { useState } from "react";

/** "Purge cache" in the admin bar: same as Studio → Settings → Cache (/api/admin/cache). */
export function AdminBarPurge({ className, iconClass, showLabel = false }: { className: string; iconClass: string; showLabel?: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");

  async function purge() {
    if (state === "busy") return;
    setState("busy");
    try {
      const res = await fetch("/api/admin/cache", { method: "POST", cache: "no-store" });
      setState(res.ok ? "done" : "error");
      if (res.ok) window.location.reload(); // show the fresh content straight away
    } catch {
      setState("error");
    }
    setTimeout(() => setState("idle"), 3000);
  }

  const label = { idle: "Purge cache", busy: "Purging…", done: "Purged", error: "Couldn't purge" }[state];
  const glyph = { idle: "icon-[lucide--rotate-ccw]", busy: "icon-[lucide--loader-circle] animate-spin", done: "icon-[lucide--check]", error: "icon-[lucide--triangle-alert]" }[state];
  return (
    <button type="button" onClick={purge} className={className} title="Clear the portal's cache so every page loads fresh content" aria-live="polite">
      <span className={`${glyph} ${iconClass}`} aria-hidden="true" />
      <span className={showLabel ? "" : "hidden xl:inline"}>{label}</span>
    </button>
  );
}
