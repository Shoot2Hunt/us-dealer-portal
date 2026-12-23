"use client";

import { useActionState } from "react";
import Link from "next/link";
import { subscribeNewsletter } from "@/lib/newsletter-actions";

/** The footer's email box: subscribes the signed-in account to promotions (src/lib/newsletter-actions.ts). */
export function NewsletterForm({ email, subscribed }: { email: string | null; subscribed: boolean }) {
  const [state, action, pending] = useActionState(subscribeNewsletter, undefined);
  if (subscribed || state?.ok) {
    return (
      <p className="font-nav text-xs text-white/70" role="status">
        <span className="icon-[lucide--circle-check] mr-1.5 h-4 w-4 align-[-3px] text-accent" aria-hidden="true" />
        You&apos;re subscribed.{" "}
        <Link href="/account?tab=notifications" className="text-white underline-offset-2 hover:underline">Manage</Link>
      </p>
    );
  }
  return (
    <form action={action} className="w-full max-w-md">
      <div className="flex">
        <label htmlFor="newsletter-email" className="sr-only">Email</label>
        <input
          id="newsletter-email"
          name="email"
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
