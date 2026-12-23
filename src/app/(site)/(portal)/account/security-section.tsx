import Link from "next/link";
import type { User } from "@/lib/db";
import { describeDevice, describePlace } from "@/lib/access-log";
import { twoFactorEnabled } from "@/lib/auth/session";
import { LoginAlertsForm, PasswordForm, SignOutEverywhereButton } from "./forms";
import type { PasswordPolicy } from "@/components/password-strength";

type Activity = { id: number; event: string; ip: string | null; userAgent: string | null; country: string | null; createdAt: Date };

const EVENT: Record<string, [string, string]> = {
  sign_in: ["Signed in", "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300"],
  sign_out: ["Signed out", "bg-panel text-muted"],
  sign_in_failed: ["Wrong password", "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-300"],
  two_factor_failed: ["Wrong 2FA code", "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-300"],
  locked_out: ["Locked out", "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"],
};

/** The rounded icon square at the top of each card. */
function CardIcon({ icon, tone = "accent" }: { icon: string; tone?: "accent" | "danger" }) {
  return (
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone === "danger" ? "bg-red-50 text-red-600 dark:bg-red-950" : "bg-accent-soft text-accent"}`}>
      <span className={`${icon} h-5 w-5`} aria-hidden="true" />
    </span>
  );
}

function CardHead({ icon, title, text, tone }: { icon: string; title: string; text: React.ReactNode; tone?: "accent" | "danger" }) {
  return (
    <div className="flex items-start gap-3">
      <CardIcon icon={icon} tone={tone} />
      <div>
        <h3 className={`text-base font-semibold ${tone === "danger" ? "text-red-700 dark:text-red-400" : ""}`}>{title}</h3>
        <p className="text-sm text-muted">{text}</p>
      </div>
    </div>
  );
}

const ago = (d: Date | null) => {
  if (!d) return null;
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 864e5);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};
const when = (d: Date) => d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Denver", timeZoneName: "short" });

/**
 * Account → Login & security: an overview of how the account is protected, login alerts, the
 * password, two-step verification, recent sign-in activity, and signing out everywhere.
 */
export function SecuritySection({
  user,
  activity,
  current,
  supportEmail,
  twoFactor,
  passwordPolicy,
}: {
  /** Studio → Security's password rules, for the strength meter. */
  passwordPolicy: PasswordPolicy;
  user: User;
  activity: Activity[];
  current: { ip: string | null; userAgent: string | null } | null;
  supportEmail: string | null;
  /** The existing two-step verification panel, rendered by the page. */
  twoFactor: React.ReactNode;
}) {
  const on = twoFactorEnabled(user);
  const codes = user.recoveryCodeHashes?.length ?? 0;
  const lastSignIn = activity.find((a) => a.event === "sign_in");
  // "This device": the newest sign-in from this browser and network.
  const thisDevice = current && activity.find((a) => a.event === "sign_in" && a.userAgent === current.userAgent && a.ip === current.ip);
  const failures = activity.filter((a) => a.event !== "sign_in" && a.event !== "sign_out").length;

  const row = "flex flex-wrap items-center justify-between gap-3 px-5 py-4";
  const badge = (ok: boolean, yes: string, no: string) => (
    <span className={`badge gap-1 ${ok ? "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-300"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-green-600" : "bg-amber-500"}`} aria-hidden="true" />
      {ok ? yes : no}
    </span>
  );

  return (
    <div className="space-y-6">
      {/* Overview */}
      <section className="card overflow-hidden p-0">
        <div className="space-y-4 p-5">
          <CardHead icon="icon-[lucide--shield-check]" title="Authentication & access" text="How your account is protected when you sign in." />
          <ul className="space-y-2 pl-1 text-sm">
            {[
              [on, "Two-step verification", on ? "A code is required at every sign-in" : "Turn it on so a stolen password alone can't get in"],
              [user.alertNewSignIn, "New sign-in alerts", user.alertNewSignIn ? "We email you about sign-ins from new devices" : "Off: you won't hear about new devices"],
              [failures === 0, "Recent activity", failures === 0 ? "No failed sign-ins recently" : `${failures} failed attempt${failures === 1 ? "" : "s"} below. Check they were you`],
            ].map(([ok, title, text]) => (
              <li key={String(title)} className="flex items-start gap-2.5">
                <span className={`${ok ? "icon-[lucide--circle-check] text-green-600" : "icon-[lucide--circle-alert] text-amber-500"} mt-0.5 h-4 w-4 shrink-0`} aria-hidden="true" />
                <span>
                  <span className="block font-medium">{title}</span>
                  <span className="block text-xs text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="divide-y divide-line border-t border-line text-sm">
          <div className={row}>
            <div>
              <p className="font-medium">Two-step verification</p>
              <p className="text-xs text-muted">
                {on ? `${user.twoFactorMethod === "email" ? "Codes by email" : "Authenticator app"} · ${codes} recovery code${codes === 1 ? "" : "s"} left` : "Not set up"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {badge(on, "Enabled", "Off")}
              <a href="#two-factor" className="btn-ghost py-1 text-xs">{on ? "Manage" : "Set up"}</a>
            </div>
          </div>
          <div className={row}>
            <div>
              <p className="font-medium">Password</p>
              <p className="text-xs text-muted">{user.passwordChangedAt ? `Last changed ${ago(user.passwordChangedAt)}` : "Never changed"}</p>
            </div>
            <a href="#password" className="btn-ghost py-1 text-xs">Change</a>
          </div>
          <div className={row}>
            <div>
              <p className="font-medium">Last sign-in</p>
              <p className="text-xs text-muted">{lastSignIn ? `${when(lastSignIn.createdAt)} · ${describeDevice(lastSignIn.userAgent)}` : "No sign-ins recorded yet"}</p>
            </div>
            <a href="#activity" className="btn-ghost py-1 text-xs">View activity</a>
          </div>
        </div>
      </section>

      {/* Login alerts + password */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-2">
          <CardHead icon="icon-[lucide--bell-ring]" title="Login alerts" text={`Emailed to ${user.email}.`} />
          <LoginAlertsForm prefs={{ alertNewSignIn: user.alertNewSignIn, alertLockout: user.alertLockout }} />
        </section>

        <section id="password" className="card scroll-mt-24 space-y-4">
          <CardHead
            icon="icon-[lucide--key-round]"
            title="Password"
            text={user.passwordChangedAt ? `Last changed ${ago(user.passwordChangedAt)}. Changing it signs you out on other devices.` : "At least 10 characters. Changing it signs you out on other devices."}
          />
          <details className="group">
            <summary className="btn-ghost inline-flex cursor-pointer list-none text-sm">
              Change password
              <span className="icon-[lucide--chevron-down] h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="mt-4">
              <PasswordForm bare policy={passwordPolicy} />
            </div>
          </details>
        </section>
      </div>

      {/* Two-step verification (the existing panel) */}
      <section id="two-factor" className="card scroll-mt-24 space-y-4">
        <CardHead
          icon="icon-[lucide--smartphone]"
          title="Two-step verification"
          text="Ask for a code when you sign in, emailed to you or from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy…)."
        />
        {twoFactor}
      </section>

      {/* Recent activity */}
      <section id="activity" className="card scroll-mt-24 overflow-hidden p-0">
        <div className="p-5">
          <CardHead icon="icon-[lucide--monitor-smartphone]" title="Recent sign-in activity" text="Sign-ins and failed attempts on your account. Don't recognize one? Change your password and sign out other devices below." />
        </div>
        {activity.length === 0 ? (
          <p className="border-t border-line px-5 py-6 text-sm text-muted">No activity recorded yet. Your next sign-in will show here.</p>
        ) : (
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-left text-sm">
              <thead className="bg-panel text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Device</th>
                  <th className="px-5 py-2.5 font-medium">Location</th>
                  <th className="px-5 py-2.5 font-medium">When</th>
                  <th className="px-5 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {activity.map((a) => {
                  const [label, cls] = EVENT[a.event] ?? [a.event, "bg-panel text-muted"];
                  const mobile = /iphone|android|ipad/i.test(a.userAgent ?? "");
                  return (
                    <tr key={a.id}>
                      <td className="whitespace-nowrap px-5 py-3">
                        <span className="inline-flex items-center gap-2">
                          <span className={`${mobile ? "icon-[lucide--smartphone]" : "icon-[lucide--monitor]"} h-4 w-4 text-muted`} aria-hidden="true" />
                          {describeDevice(a.userAgent)}
                          {a === thisDevice && <span className="badge bg-accent-soft text-accent-dark">This device</span>}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-muted">{describePlace(a)}</td>
                      <td className="whitespace-nowrap px-5 py-3 text-muted">{when(a.createdAt)}</td>
                      <td className="px-5 py-3"><span className={`badge ${cls}`}>{label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Danger zone */}
      <section className="card space-y-1 border-red-200 dark:border-red-900">
        <CardHead icon="icon-[lucide--triangle-alert]" tone="danger" title="Danger zone" text="Use these if you think someone else has been in your account." />
        <div className="divide-y divide-line text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="font-medium">Sign out all other devices</p>
              <p className="text-xs text-muted">Every browser signed in to your account is signed out, except this one.</p>
            </div>
            <SignOutEverywhereButton />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="font-medium">Close your account</p>
              <p className="text-xs text-muted">Your orders and invoices are tied to your account, so our team closes it for you once everything is settled.</p>
            </div>
            <Link href="/contact" className="btn-ghost border-red-200 text-sm text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400">
              Ask us to close it
            </Link>
          </div>
        </div>
      </section>

      {/* Help */}
      <section className="flex flex-wrap items-center gap-4 rounded-lg bg-panel p-5">
        <CardIcon icon="icon-[lucide--life-buoy]" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Need help with your account security?</p>
          <p className="text-sm text-muted">Locked out, lost your phone, or saw something you don&apos;t recognize? Reach out{supportEmail ? ` at ${supportEmail}` : ""}.</p>
        </div>
        <Link href="/contact" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          Contact support <span className="icon-[lucide--arrow-right] h-4 w-4" aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}
