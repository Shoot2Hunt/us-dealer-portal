"use client";

import { isHexColor } from "@/lib/rich-text";

/** A #rrggbb color: the browser's picker beside the code itself. */
export function ColorInput({ id, label, value, onChange, aria }: { id: string; label: string; value: string; onChange: (v: string) => void; aria: object }) {
  return (
    <div className="flex max-w-56 items-center gap-2">
      <input type="color" aria-label={`Pick ${label.toLowerCase()}`} className="h-9 w-11 shrink-0 cursor-pointer rounded border border-line bg-surface p-1" value={isHexColor(value) ? value : "#888888"} onChange={(e) => onChange(e.target.value)} />
      <input id={id} className="input font-mono" value={value} maxLength={7} placeholder="#rrggbb" onChange={(e) => onChange(e.target.value)} {...aria} />
    </div>
  );
}
