"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { confirmFirstTwoFactor, type AccountState } from "@/app/(site)/(portal)/account/actions";
import { handOffRecoveryCodes } from "@/lib/recovery-handoff";

async function confirm(prev: AccountState, form: FormData): Promise<AccountState> {
  const result = await confirmFirstTwoFactor(prev, form);
  // The recovery codes are shown once, on the profile; they ride along in this tab only.
  if (result?.ok && result.codes) handOffRecoveryCodes(result.codes);
  return result;
}

export function SetupForm() {
  const [state, action, pending] = useActionState(confirm, undefined);
  const router = useRouter();
  const done = !!state?.ok;

  useEffect(() => {
    if (done) router.replace("/account?2fa=enabled#two-factor");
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
