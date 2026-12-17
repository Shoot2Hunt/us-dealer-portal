"use client";

import { useEffect, useRef } from "react";

type Grecaptcha = { ready: (cb: () => void) => void; execute: (siteKey: string, opts: { action: string }) => Promise<string> };
declare global {
  interface Window {
    grecaptcha?: Grecaptcha;
  }
}

/** Don't hold a submit forever if Google's script is blocked or slow: send it without a token. */
const TOKEN_WAIT_MS = 8000;

/**
 * Invisible reCAPTCHA v3 for one form (src/lib/recaptcha.ts). Put it inside the <form>.
 * Renders nothing visible besides Google's small badge; with no site key, nothing at all.
 *
 * Each token can be checked only once (and expires after 2 minutes), so a fresh one is fetched
 * on every submit: the submit is held, the token put in the hidden "captchaToken" field, then
 * the form is submitted again. A token fetched once on page load would be refused the second
 * time the form is sent (after a wrong password or a failed upload, say).
 */
export function Captcha({ siteKey, action }: { siteKey: string | null; action: string }) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const form = input.current?.form;
    if (!siteKey || !form) return;

    const src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
    if (!document.querySelector(`script[src="${src}"]`)) {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      document.head.append(script);
    }

    let ready = false; // true for the one submit that carries a fresh token
    let busy = false;
    const token = () =>
      new Promise<string>((resolve) => {
        const timer = setTimeout(() => resolve(""), TOKEN_WAIT_MS);
        const run = () =>
          window.grecaptcha!.ready(() => {
            window.grecaptcha!.execute(siteKey, { action }).then(
              (t) => (clearTimeout(timer), resolve(t)),
              () => (clearTimeout(timer), resolve("")),
            );
          });
        // The script may still be loading on a fast submit: wait for it.
        if (window.grecaptcha) run();
        else {
          const poll = setInterval(() => window.grecaptcha && (clearInterval(poll), run()), 100);
          setTimeout(() => clearInterval(poll), TOKEN_WAIT_MS);
        }
      });

    // Runs on the form itself, before React's own submit handling (which listens higher up).
    const onSubmit = (e: SubmitEvent) => {
      if (ready) {
        ready = false; // this submit uses the token; the next one gets its own
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;
      busy = true;
      const submitter = e.submitter;
      token().then((t) => {
        busy = false;
        if (input.current) input.current.value = t;
        ready = true;
        form.requestSubmit(submitter && form.contains(submitter) ? submitter : undefined);
      });
    };
    form.addEventListener("submit", onSubmit);
    return () => form.removeEventListener("submit", onSubmit);
  }, [siteKey, action]);

  if (!siteKey) return null;
  return <input ref={input} type="hidden" name="captchaToken" defaultValue="" />;
}
