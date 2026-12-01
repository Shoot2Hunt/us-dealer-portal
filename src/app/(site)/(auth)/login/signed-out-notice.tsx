"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const noopSubscribe = () => () => {};

/**
 * Green "you've been signed out" banner pinned to the top of the screen. Fades out after a few seconds.
 * Portaled into <body>: the login card's wrappers animate with transforms, which would otherwise
 * make `position: fixed` stick to the card instead of the viewport.
 */
export function SignedOutNotice({ message = "You have been signed out." }: { message?: string }) {
  const [visible, setVisible] = useState(true);
  // False on the server, true in the browser: the portal needs document.body.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  useEffect(() => {
    // Drop ?signedOut=1 / ?reason=idle so a refresh or bookmark doesn't show the banner again.
    const url = new URL(window.location.href);
    url.searchParams.delete("signedOut");
    url.searchParams.delete("reason");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    const timer = setTimeout(() => setVisible(false), 5000);
    return () => clearTimeout(timer);
  }, []);

  if (!mounted) return null;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className={`fixed inset-x-0 top-4 z-50 flex justify-center px-4 transition-all duration-300 ${visible ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-4 opacity-0"}`}
    >
      <div className="flex items-center gap-2 rounded-lg bg-green-600 px-4 py-3 text-sm font-medium text-white shadow-lg">
        <span className="icon-[lucide--circle-check] h-5 w-5 shrink-0" aria-hidden="true" />
        {message}
        <button
          type="button"
          onClick={() => setVisible(false)}
          className="ml-2 rounded p-0.5 text-white/80 hover:bg-white/15 hover:text-white"
          aria-label="Dismiss"
        >
          <span className="icon-[lucide--x] block h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
