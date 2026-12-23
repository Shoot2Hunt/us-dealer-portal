"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  beginEmailTwoFactor,
  confirmFirstEmailTwoFactor,
  confirmFirstTwoFactor,
  type AccountState,
} from "@/app/(site)/(portal)/account/actions";
import { handOffRecoveryCodes } from "@/lib/recovery-handoff";

async function confirmApp(prev: AccountState, form: FormData): Promise<AccountState> {
  const result = await confirmFirstTwoFactor(prev, form);
  // The recovery codes are shown once, on the profile; they ride along in this tab only.
  if (result?.ok && result.codes) handOffRecoveryCodes(result.codes);
  return result;
}

/** The 6-digit code: from the authenticator app, or from the email we just sent. */
export function SetupForm({ method }: { method: "app" | "email" }) {
  const [state, action, pending] = useActionState(method === "app" ? confirmApp : confirmFirstEmailTwoFactor, undefined);
  const router = useRouter();
  const done = !!state?.ok;

  useEffect(() => {
    if (done) router.replace("/account?tab=security&2fa=enabled#two-factor");
  }, [done, router]);

  return (
    <form action={action} className="mt-2 space-y-3">
      <label className="sr-only" htmlFor="setup-code">6-digit code</label>
      <input
        className="input text-center font-mono text-lg tracking-[0.3em]"
        id="setup-code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        required
        maxLength={20}
        placeholder="123456"
      />
      {state?.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      <button className="btn w-full" disabled={pending || done} aria-busy={pending || done}>
        {done ? "All set. Opening your profile…" : pending ? "Checking…" : "Turn on and continue"}
      </button>
    </form>
  );
}

/** "Email me a code" (or, once one was sent, "Send a new code"). */
export function EmailStartForm({ resend = false }: { resend?: boolean }) {
  const [state, action, pending] = useActionState(beginEmailTwoFactor, undefined);
  return (
    <form action={action} className={resend ? "text-center text-sm" : "mt-3"}>
      <button
        className={resend ? "font-medium text-accent hover:underline disabled:opacity-60" : "btn w-full"}
        disabled={pending}
      >
        {pending ? "Sending…" : resend ? "Send a new code" : "Email me a code"}
      </button>
      {state?.error && <p className="mt-1 text-sm text-red-700" role="alert">{state.error}</p>}
      {resend && state?.message && <p className="mt-1 text-sm text-green-700" role="status">{state.message}</p>}
    </form>
  );
}
