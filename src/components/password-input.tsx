"use client";

import { useState } from "react";

/** A password field with a show/hide button, so people can check what they typed. */
export function PasswordInput({ className = "", ...rest }: Omit<React.ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input {...rest} type={visible ? "text" : "password"} className={`input pr-10 ${className}`} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted hover:text-fg"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        title={visible ? "Hide password" : "Show password"}
      >
        <span className={`${visible ? "icon-[lucide--eye-off]" : "icon-[lucide--eye]"} h-4 w-4`} aria-hidden="true" />
      </button>
    </div>
  );
}
