"use client";

import { useActionState, useState } from "react";
import { PasswordInput } from "@/components/password-input";
import { PasswordStrength, PasswordsMatch, type PasswordPolicy } from "@/components/password-strength";
import { setPassword } from "../actions";

export function SetPasswordForm({ token, policy }: { token: string; policy: PasswordPolicy }) {
  const [state, action, pending] = useActionState(setPassword, undefined);
  const [password, setPasswordValue] = useState("");
  const [confirm, setConfirm] = useState("");
  return (
    <form action={action} className="mt-5 space-y-4">
      <input type="hidden" name="token" value={token} />
      <div>
        <label className="label" htmlFor="password">New password</label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          minLength={policy.min}
          required
          value={password}
          onChange={(e) => setPasswordValue(e.target.value)}
          aria-describedby="password-strength"
        />
        <PasswordStrength id="password-strength" password={password} policy={policy} />
      </div>
      <div>
        <label className="label" htmlFor="confirm">Confirm password</label>
        <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <PasswordsMatch password={password} confirm={confirm} />
      </div>
      {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      <button className="btn w-full" disabled={pending}>{pending ? "Saving…" : "Save and sign in"}</button>
    </form>
  );
}
