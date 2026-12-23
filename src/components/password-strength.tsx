"use client";

import { passwordStrength } from "@/lib/auth/password-strength";

export type PasswordPolicy = { min: number; blockCommon: boolean; email?: string };

const BAR = ["bg-red-500", "bg-red-500", "bg-amber-500", "bg-lime-500", "bg-green-600"];
const TEXT = ["text-red-700 dark:text-red-400", "text-red-700 dark:text-red-400", "text-amber-700 dark:text-amber-400", "text-lime-700 dark:text-lime-400", "text-green-700 dark:text-green-400"];

/**
 * Live strength meter under a new-password field: four bars, a label, the rules the server
 * checks (each ticked when met) and the most useful tip. Same rules as the server, so a password
 * it shows as allowed is accepted.
 */
export function PasswordStrength({ password, policy, id }: { password: string; policy: PasswordPolicy; id?: string }) {
  const s = passwordStrength(password, policy);
  const empty = password.length === 0;
  return (
    <div id={id} className="mt-2 space-y-2 text-xs" aria-live="polite">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1" aria-hidden="true">
          {[1, 2, 3, 4].map((n) => (
            <span key={n} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${!empty && (s.score >= n || (s.score === 0 && n === 1)) ? BAR[s.score] : "bg-line"}`} />
          ))}
        </div>
        <span className={`w-20 text-right font-semibold ${empty ? "text-muted" : TEXT[s.score]}`}>{empty ? "Strength" : s.label}</span>
      </div>
      <ul className="space-y-0.5">
        {s.rules.map((r) => (
          <li key={r.label} className={`flex items-center gap-1.5 ${r.ok ? "text-green-700 dark:text-green-400" : "text-muted"}`}>
            <span className={`${r.ok ? "icon-[lucide--circle-check]" : "icon-[lucide--circle]"} h-3.5 w-3.5 shrink-0`} aria-hidden="true" />
            {r.label}
          </li>
        ))}
      </ul>
      {!empty && s.tips[0] && <p className="text-muted">{s.tips[0]}</p>}
    </div>
  );
}

/** Under the confirm field: whether the two passwords match, once something is typed. */
export function PasswordsMatch({ password, confirm }: { password: string; confirm: string }) {
  if (!confirm) return null;
  const ok = password === confirm;
  return (
    <p className={`mt-1.5 flex items-center gap-1.5 text-xs ${ok ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"}`} aria-live="polite">
      <span className={`${ok ? "icon-[lucide--circle-check]" : "icon-[lucide--circle-x]"} h-3.5 w-3.5`} aria-hidden="true" />
      {ok ? "Passwords match" : "Passwords don't match yet"}
    </p>
  );
}
