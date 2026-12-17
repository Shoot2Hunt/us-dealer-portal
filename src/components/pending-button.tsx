"use client";

import { useFormStatus } from "react-dom";

/** A form's submit button that says it's working, so a slow action (emails, DB writes) never looks dead. */
export function PendingButton({ children, pendingText, className = "btn", disabled }: { children: React.ReactNode; pendingText: string; className?: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={disabled || pending} aria-busy={pending}>
      {pending ? (
        <span className="inline-flex items-center justify-center gap-1.5">
          <span className="icon-[lucide--loader-circle] h-4 w-4 animate-spin" aria-hidden="true" /> {pendingText}
        </span>
      ) : (
        children
      )}
    </button>
  );
}
