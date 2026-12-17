"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Captcha } from "@/components/captcha";
import { login } from "../actions";

export function LoginForm({ next, captchaKey }: { next: string; captchaKey: string | null }) {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form action={action} className="mt-5 space-y-4">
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
      {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      <button className="btn w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
