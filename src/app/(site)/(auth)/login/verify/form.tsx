"use client";

import { useActionState } from "react";
import { resendLoginCode, verifyLogin } from "../../actions";

export function VerifyForm() {
  const [state, action, pending] = useActionState(verifyLogin, undefined);
  return (
    <form action={action} className="mt-5 space-y-4">
      <div>
        <label className="label" htmlFor="code">Code</label>
        <input
          className="input text-center font-mono text-lg tracking-[0.3em]"
          id="code"
          name="code"
          autoComplete="one-time-code"
          autoFocus
          required
          maxLength={20}
          placeholder="123456"
        />
      </div>
      {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      <button className="btn w-full" disabled={pending}>{pending ? "Checking…" : "Verify and sign in"}</button>
    </form>
  );
}

/** For accounts that get their code by email. */
export function ResendCodeForm() {
  const [state, action, pending] = useActionState(resendLoginCode, undefined);
  return (
    <form action={action} className="mt-3 text-center text-sm">
      <button className="font-medium text-accent hover:underline disabled:opacity-60" disabled={pending}>
        {pending ? "Sending…" : "Send a new code"}
      </button>
      {state?.error && <p className="mt-1 text-red-700" role="alert">{state.error}</p>}
      {state?.notice && <p className="mt-1 text-green-700" role="status">{state.notice}</p>}
    </form>
  );
}
