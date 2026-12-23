"use client";

import { useActionState } from "react";
import { subscribeNewsletter } from "@/lib/newsletter-actions";

/** The footer's email box: adds the email to the Mailchimp list (src/lib/newsletter-actions.ts). */
export function NewsletterForm({ email, id = "newsletter-email" }: { email: string | null; id?: string }) {
  const [state, action, pending] = useActionState(subscribeNewsletter, undefined);
  if (state?.ok) {
    return (
      <p className="max-w-md font-nav text-xs text-white/70" role="status">
        <span className="icon-[lucide--circle-check] mr-1.5 h-4 w-4 align-[-3px] text-accent" aria-hidden="true" />
        {state.message}
      </p>
    );
  }
  return (
    <form action={action} className="w-full max-w-md">
      <div className="flex">
        <label htmlFor={id} className="sr-only">Email</label>
        <input
          id={id}
          name="email"
          autoComplete="email"
          type="email"
          required
          defaultValue={email ?? ""}
          placeholder="your@email.com"
          className="min-w-0 flex-1 border border-white/15 bg-white/[0.03] px-4 py-3 font-nav text-xs text-white placeholder:text-white/35 focus:border-accent focus:outline-none"
        />
        <button disabled={pending} className="shrink-0 bg-accent px-6 font-nav text-xs font-bold uppercase tracking-widest text-white transition-colors hover:bg-accent-dark disabled:opacity-70">
          {pending ? "…" : "Subscribe"}
        </button>
      </div>
      {state && !state.ok && (
        <p role="alert" className="mt-2 font-nav text-xs text-red-400">{state.message}</p>
      )}
    </form>
  );
}
