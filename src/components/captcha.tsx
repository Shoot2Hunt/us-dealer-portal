"use client";

import { useEffect, useRef } from "react";

type Grecaptcha = { ready: (cb: () => void) => void; execute: (siteKey: string, opts: { action: string }) => Promise<string> };
declare global {
  interface Window {
    grecaptcha?: Grecaptcha;
  }
}

/** Google's tokens expire after 2 minutes; fetch a fresh one well before that. */
const REFRESH_MS = 90_000;

/**
 * Invisible reCAPTCHA v3 for one form (src/lib/recaptcha.ts). Put it inside the <form>: it
 * keeps a fresh token in a hidden "captchaToken" field for the server to check. Renders
 * nothing visible besides Google's small badge. With no site key, it renders nothing.
 */
export function Captcha({ siteKey, action }: { siteKey: string | null; action: string }) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!siteKey) return;
    let stopped = false;
    const refresh = () =>
      window.grecaptcha?.ready(() => {
        window.grecaptcha!.execute(siteKey, { action })
          .then((token) => {
            if (!stopped && input.current) input.current.value = token;
          })
          .catch(() => {}); // the server will say so if there's no token
      });

    const src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
    let script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = src;
      script.async = true;
      document.head.append(script);
    }
    if (window.grecaptcha) refresh();
    else script.addEventListener("load", refresh, { once: true });
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
      script?.removeEventListener("load", refresh);
    };
  }, [siteKey, action]);

  if (!siteKey) return null;
  return <input ref={input} type="hidden" name="captchaToken" defaultValue="" />;
}
