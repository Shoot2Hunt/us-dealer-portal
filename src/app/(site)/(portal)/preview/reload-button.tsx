"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** Picks up the latest edits from Studio without a full reload. */
export function ReloadButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn-ghost inline-flex items-center gap-1.5 text-sm" disabled={pending} onClick={() => start(() => router.refresh())}>
      <span className={`icon-[lucide--refresh-cw] h-4 w-4 ${pending ? "animate-spin" : ""}`} aria-hidden="true" />
      {pending ? "Refreshing…" : "Show latest edits"}
    </button>
  );
}
