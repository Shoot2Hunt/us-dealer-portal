"use client";

import { useSyncExternalStore } from "react";

/*
 * Dark mode. The choice is "light", "dark" or nothing (follow the device), kept in
 * localStorage. A "dark" class on <html> switches the palette (globals.css).
 */

const KEY = "theme";
type Choice = "light" | "dark" | "system";

/**
 * Runs while the HTML is parsed, before the first paint, so a dark page never flashes white
 * (node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md). It also
 * follows the device's setting live while no choice is saved.
 */
const SCRIPT = `(function(){try{var m=matchMedia("(prefers-color-scheme: dark)");var a=function(){var t=localStorage.getItem("${KEY}");document.documentElement.classList.toggle("dark",t==="dark"||(t!=="light"&&m.matches))};a();m.addEventListener("change",a);window.__applyTheme=a}catch(e){}})()`;

/** Put first in <body>. Plain text on the client, so React doesn't warn about rendering a script. */
export function ThemeScript() {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: SCRIPT }}
    />
  );
}

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const read = (): Choice => {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
};

function choose(choice: Choice) {
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // Private mode without storage: still switch for this page.
  }
  const apply = (window as Window & { __applyTheme?: () => void }).__applyTheme;
  if (apply) apply();
  else document.documentElement.classList.toggle("dark", choice === "dark");
  listeners.forEach((l) => l());
}

const OPTIONS: { value: Choice; label: string; icon: string }[] = [
  { value: "light", label: "Light", icon: "icon-[lucide--sun]" },
  { value: "dark", label: "Dark", icon: "icon-[lucide--moon]" },
  { value: "system", label: "System", icon: "icon-[lucide--monitor]" },
];

/** Light / Dark / System switch (user menu). */
export function ThemeToggle() {
  // "system" on the server, the saved choice in the browser.
  const current = useSyncExternalStore(subscribe, read, () => "system" as Choice);
  return (
    <div className="flex items-center justify-between gap-2 px-4 py-2">
      <span className="text-muted">Theme</span>
      <div role="radiogroup" aria-label="Theme" className="flex rounded-md border border-line bg-panel p-0.5">
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={current === o.value}
            title={o.label}
            onClick={() => choose(o.value)}
            className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${current === o.value ? "bg-surface text-accent shadow-sm" : "text-muted hover:text-fg"}`}
          >
            <span className={`${o.icon} h-4 w-4`} aria-hidden="true" />
            <span className="sr-only">{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
