"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import { Captcha } from "@/components/captcha";
import { REMEMBER_DAYS } from "@/lib/auth/token";
import { login } from "../actions";

export function LoginForm({ next, captchaKey }: { next: string; captchaKey: string | null }) {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form
      action={action}
      // Sent by hand: a plain form action clears every field after a wrong password, which also
      // unticked "Remember me" without anyone noticing. `action` still covers a submit before
      // this script has loaded.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="mt-5 space-y-4"
    >
      <Captcha siteKey={captchaKey} action="login" />
      <input type="hidden" name="next" value={next} />
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <label className="label is-required" htmlFor="password">Password</label>
          <Link href="/forgot-password" className="text-xs text-accent hover:underline">Forgot password?</Link>
        </div>
        <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="remember" className="h-4 w-4" />
        Remember me for {REMEMBER_DAYS} days
      </label>
      {state?.error &&<p className="text-sm text-red-700">{state.error}</p>}
      <button className="btn w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
