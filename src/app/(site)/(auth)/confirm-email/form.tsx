"use client";

import { useActionState } from "react";
import Link from "next/link";
import { confirmEmail } from "./actions";

/** A button, not an automatic change on page load: mail scanners that open links can't confirm it. */
export function ConfirmEmailForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState(confirmEmail, undefined);
  if (state?.ok) {
    return (
      <div className="mt-4 space-y-4 text-sm">
        <p role="status" className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-green-800">
          Done. You now sign in with <strong>{state.email}</strong>. Your password and two-step verification haven&apos;t changed.
        </p>
        <Link href="/account?tab=profile" className="btn w-full">Go to your account</Link>
      </div>
    );
  }
  return (
    <form action={action} className="mt-5 space-y-4">
      <input type="hidden" name="token" value={token} />
      <p className="rounded-md bg-panel px-3 py-2 text-sm">
        New email: <strong className="break-all">{email}</strong>
      </p>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button className="btn w-full" disabled={pending}>{pending ? "Confirming…" : "Confirm new email"}</button>
    </form>
  );
}
