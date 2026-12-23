"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { clearHandedOffCodes, useHandedOffCodes } from "@/lib/recovery-handoff";
import { useFormStatus } from "react-dom";
import type { Address } from "@/lib/db/schema";
import { PhoneInput } from "@/components/phone-input";
import { PasswordInput } from "@/components/password-input";
import { PasswordStrength, PasswordsMatch, type PasswordPolicy } from "@/components/password-strength";
import {
  beginEmailTwoFactor,
  beginTwoFactorSetup,
  cancelPendingEmail,
  cancelTwoFactorSetup,
  changePassword,
  confirmEmailTwoFactor,
  confirmTwoFactorSetup,
  regenerateRecoveryCodes,
  requestEmailChange,
  signOutEverywhere,
  updateNotifications,
  updateLoginAlerts,
  updateProfile,
  type AccountState,
} from "./actions";

function Result({ state }: { state: AccountState }) {
  if (state?.error) return <p className="text-sm text-red-700" role="alert">{state.error}</p>;
  if (state?.message) return <p className="text-sm text-green-700" role="status">{state.message}</p>;
  return null;
}

function Submit({ children, pendingText, className = "btn" }: { children: React.ReactNode; pendingText: string; className?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending}>{pending ? pendingText : children}</button>;
}

// --- Sign-in email ---

/**
 * Profile → Change email: new address and current password; we email a link to the new address
 * and nothing changes until it's clicked. While one is waiting, shows it with Resend and Cancel.
 */
export function EmailChangeForm({ email, pending }: { email: string; pending: { email: string; expires: string } | null }) {
  const [state, action] = useActionState(requestEmailChange, undefined);
  const [cancelState, cancel] = useActionState(cancelPendingEmail, undefined);
  const [open, setOpen] = useState(false);
  // A link was sent: close the form (adjusting state during render, as React recommends over an effect).
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.ok) setOpen(false);
  }

  // The Email line itself, with Change beside it (same look as the profile's other facts).
  const line = (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span>
        <span className="text-muted">Email: </span>
        <span className="font-medium break-all">{email}</span>
      </span>
      {!open && (
        <button type="button" className="text-sm font-medium text-accent hover:underline" onClick={() => setOpen(true)}>
          {pending ? "Change again" : "Change"}
        </button>
      )}
    </p>
  );

  // Below the facts' first row: full width, so the form and notices have room.
  let panel: React.ReactNode = null;
  if (open) {
    panel = (
      <form action={action} className="grid gap-3 rounded-md border border-line p-3 sm:col-span-2 sm:grid-cols-2">
        <div className="grid gap-1">
          <label className="label" htmlFor="new-email">New email</label>
          <input id="new-email" name="email" type="email" required maxLength={200} autoComplete="email" defaultValue={pending?.email ?? ""} className="input" />
        </div>
        <div className="grid gap-1">
          <label className="label" htmlFor="email-password">Current password</label>
          <PasswordInput id="email-password" name="password" required autoComplete="current-password" />
        </div>
        <p className="text-xs text-muted sm:col-span-2">
          We&apos;ll email a confirmation link to the new address and let {email} know. You keep signing in with {email} until the link is clicked.
        </p>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Submit pendingText="Sending…">Send confirmation link</Submit>
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
        </div>
        <div className="sm:col-span-2">
          <Result state={state} />
        </div>
      </form>
    );
  } else if (pending) {
    panel = (
      <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900 sm:col-span-2 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
        <p className="flex items-start gap-2">
          <span className="icon-[lucide--mail-check] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Waiting for you to confirm <strong className="break-all">{pending.email}</strong>. Click the link we sent there (it works until {pending.expires}).
            Until then, keep signing in with {email}.
          </span>
        </p>
        <form action={cancel}>
          <Submit pendingText="Cancelling…" className="btn-ghost">Cancel change</Submit>
        </form>
        <Result state={state} />
      </div>
    );
  } else if (cancelState) {
    panel = (
      <div className="sm:col-span-2">
        <Result state={cancelState} />
      </div>
    );
  }

  return (
    <>
      {line}
      {panel}
    </>
  );
}

// --- License renewal ---

/**
 * Renewed FFL or SOT: the new expiration date plus a copy, sent to /api/account/license (its own
 * request, so the file can be up to 4MB). Staff are emailed; a verified SOT is re-checked.
 */
export function LicenseRenewalForm({ hasSot }: { hasSot: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<AccountState>(undefined);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setState(undefined);
    try {
      const res = await fetch("/api/account/license", { method: "POST", body: new FormData(form) });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; message?: string } | null;
      if (!json?.ok) setState({ error: json?.error ?? "Couldn't save your renewal. Please try again." });
      else {
        setState({ ok: true, message: json.message });
        form.reset();
        router.refresh();
      }
    } catch {
      setState({ error: "Couldn't reach the server. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="sm:col-span-2">
      <summary className="w-fit cursor-pointer text-sm font-medium text-accent hover:underline">Renewed your license? Update the expiration date</summary>
      <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-[auto_auto_1fr_auto] sm:items-end">
        <div>
          <label className="label" htmlFor="renew_kind">License</label>
          <select id="renew_kind" name="kind" className="input" defaultValue="ffl" required>
            <option value="ffl">FFL</option>
            <option value="sot">SOT{hasSot ? "" : " (add)"}</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="renew_expires">New expiration date</label>
          <input id="renew_expires" name="expires" type="date" className="input" required />
        </div>
        <div>
          <label className="label" htmlFor="renew_file">Copy of the renewed license</label>
          <input id="renew_file" name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="input py-1.5" required />
        </div>
        <button className="btn" disabled={busy}>{busy ? "Uploading…" : "Save"}</button>
        <p className="text-xs text-muted sm:col-span-4">
          PDF, JPG, PNG or WebP, up to 4MB. The new date applies right away and our team is notified. A renewed SOT is checked
          again before SOT-only items can be ordered.
        </p>
        <div className="sm:col-span-4"><Result state={state} /></div>
      </form>
    </details>
  );
}

// --- Profile ---

const ADDRESS_FIELDS: [keyof Address, string, string?][] = [
  ["firstName", "First name", "given-name"],
  ["lastName", "Last name", "family-name"],
  ["company", "Company", "organization"],
  ["phone", "Phone", "tel"],
  ["address1", "Street address", "address-line1"],
  ["address2", "Apt, suite, unit", "address-line2"],
  ["city", "City", "address-level2"],
  ["state", "State", "address-level1"],
  ["postcode", "ZIP code", "postal-code"],
];

/**
 * Name, phone and default shipping address in one set of fields: the first and last name and
 * phone here are also the account's name and phone (updateProfile). With no address saved yet,
 * they start from the account's current name and phone.
 */
export function ProfileForm({ name, phone, address }: { name: string; phone: string; address: Address | null }) {
  const [state, action] = useActionState(updateProfile, undefined);
  const parts = name.trim().split(/\s+/);
  const start: Partial<Address> = {
    ...address,
    // "Mary Ann Smith" → "Mary Ann" + "Smith".
    firstName: address?.firstName ?? (parts.length > 1 ? parts.slice(0, -1).join(" ") : (parts[0] ?? "")),
    lastName: address?.lastName ?? (parts.length > 1 ? parts.at(-1) : ""),
    phone: address?.phone ?? phone,
  };
  return (
    <form action={action} className="card space-y-4 text-sm">
      <fieldset className="space-y-2">
        <legend className="font-medium">Name, phone and shipping address</legend>
        <p className="text-xs text-muted">The address is filled in for you at checkout. You can still change it on each order.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {ADDRESS_FIELDS.map(([key, label, autoComplete]) => {
            const required = key === "firstName" || key === "lastName";
            return (
              <div key={key} className={key === "address1" ? "sm:col-span-2" : ""}>
                {/* .label adds the red star itself for required fields (globals.css). */}
                <label className="label" htmlFor={`ship_${key}`}>{label}</label>
                {key === "phone" ? (
                  <PhoneInput id="ship_phone" name="ship_phone" defaultValue={start.phone ?? ""} autoComplete="tel" />
                ) : (
                  <input className="input" id={`ship_${key}`} name={`ship_${key}`} defaultValue={start[key] ?? ""} autoComplete={`shipping ${autoComplete}`} required={required} />
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
      <Result state={state} />
      <Submit pendingText="Saving…">Save profile</Submit>
    </form>
  );
}

// --- Password ---

/**
 * `bare`: without its own card and stacked in one column, for use inside a narrower card.
 * `policy`: the password rules, for the strength meter under the new password.
 */
export function PasswordForm({ bare = false, policy }: { bare?: boolean; policy: PasswordPolicy }) {
  const [state, action] = useActionState(changePassword, undefined);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  // A successful change clears the form (key below), so the meter starts over too.
  const [prevOk, setPrevOk] = useState(state?.ok);
  if (state?.ok !== prevOk) {
    setPrevOk(state?.ok);
    if (state?.ok) {
      setPassword("");
      setConfirm("");
    }
  }
  return (
    // key resets the inputs after a successful change
    <form key={state?.ok ? "done" : "form"} action={action} className={`grid gap-3 text-sm ${bare ? "grid-cols-1" : "card sm:grid-cols-3"}`}>
      <div>
        <label className="label" htmlFor="current">Current password</label>
        <input className="input" id="current" name="current" type="password" autoComplete="current-password" required />
      </div>
      <div>
        <label className="label" htmlFor="password">New password</label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          minLength={policy.min}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby="password-strength"
        />
        <PasswordStrength id="password-strength" password={password} policy={policy} />
      </div>
      <div>
        <label className="label" htmlFor="confirm">Confirm new password</label>
        <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <PasswordsMatch password={password} confirm={confirm} />
      </div>
      {/* Spanning 3 columns only in the 3-column layout: in the stacked one it would add columns. */}
      <div className={`space-y-3 ${bare ? "" : "sm:col-span-3"}`}>
        <Result state={state} />
        <Submit pendingText="Changing…">Change password</Submit>
      </div>
    </form>
  );
}

// --- Two-step verification ---

/**
 * One component for every 2FA state, so the recovery codes shown right after
 * turning it on stay on screen when the page refreshes underneath.
 */
export function TwoFactorPanel(p: {
  enabled: boolean;
  /** "email" also while an email setup is waiting for its code (emailPending). */
  method: "app" | "email";
  emailPending: boolean;
  email: string;
  enabledOn: string | null;
  codesLeft: number;
  /** A pending authenticator-app secret: setting one up, or switching to one from email. */
  setup: { qr: string; secret: string } | null;
}) {
  const [confirmState, confirmAction] = useActionState(confirmTwoFactorSetup, undefined);
  const [regenState, regenAction] = useActionState(regenerateRecoveryCodes, undefined);
  const [emailStartState, emailStartAction] = useActionState(beginEmailTwoFactor, undefined);
  const [emailConfirmState, emailConfirmAction] = useActionState(confirmEmailTwoFactor, undefined);
  // Codes from the first-sign-in setup screen, handed over in this tab.
  const handedOff = useHandedOffCodes();
  const fresh = regenState?.codes ?? confirmState?.codes;
  const codes = p.enabled ? (fresh ?? handedOff ?? undefined) : undefined;

  if (p.enabled && p.method === "email" && !p.setup) {
    return (
      <div className="card space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge bg-green-100 text-green-800">On</span>
          <span className="text-muted">
            Each time you sign in, we email a code to {p.email}.
          </span>
        </div>
        {emailConfirmState?.message && <Result state={emailConfirmState} />}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-muted">
            For stronger protection, use an authenticator app instead.
          </p>
          <form action={beginTwoFactorSetup}>
            <Submit className="btn-ghost" pendingText="Starting…">Switch to an authenticator app</Submit>
          </form>
        </div>
      </div>
    );
  }

  if (p.enabled && !p.setup) {
    return (
      <div className="card space-y-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="badge bg-green-100 text-green-800">On</span>
          <span className="text-muted">
            Since {p.enabledOn}. {p.codesLeft} of 10 recovery codes left.
          </span>
        </div>

        {codes && (
          <RecoveryCodes
            codes={codes}
            message={fresh ? (regenState?.codes ? regenState : confirmState)?.message : undefined}
            onDone={fresh ? undefined : clearHandedOffCodes}
          />
        )}
        {!codes && p.codesLeft <= 3 && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">You&apos;re running low on recovery codes. Create a new set below.</p>
        )}

        <form action={regenAction} className="space-y-2 border-t border-line pt-4">
          <p className="font-medium">New recovery codes</p>
          <p className="text-muted">Lost your codes or used most of them? Make a new set. The old ones stop working.</p>
          <div className="flex flex-wrap gap-2">
            <CodeInput name="code" className="max-w-40" />
            <Submit className="btn-ghost" pendingText="Creating…">Create new codes</Submit>
          </div>
          {!regenState?.codes && <Result state={regenState} />}
        </form>
        {/* Two-step verification is required, so there's no way to turn it off here. Lost phone and codes: an admin uses "Reset 2FA" on the Dealers page. */}
      </div>
    );
  }

  if (p.setup) {
    return (
      <div className="card space-y-4 text-sm">
        {p.enabled && (
          <p className="text-muted">
            Switching to an authenticator app. Until you finish, we&apos;ll keep emailing you codes.
          </p>
        )}
        <ol className="list-decimal space-y-4 pl-5">
          <li>
            <p className="font-medium">Scan this QR code with your authenticator app.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.setup.qr} alt="QR code for your authenticator app" width={180} height={180} className="mt-2 rounded border border-line" />
            <p className="mt-2 text-muted">
              Can&apos;t scan it? Enter this key in the app instead:{" "}
              <code className="select-all rounded bg-panel px-1.5 py-0.5 font-mono text-fg">{p.setup.secret}</code>
            </p>
          </li>
          <li>
            <form action={confirmAction} className="space-y-2">
              <label className="font-medium" htmlFor="setup-code">Enter the 6-digit code the app shows.</label>
              <div className="flex flex-wrap gap-2">
                <CodeInput id="setup-code" name="code" className="max-w-40" autoFocus />
                <Submit pendingText="Checking…">Turn on</Submit>
              </div>
              <Result state={confirmState} />
            </form>
          </li>
        </ol>
        <form action={cancelTwoFactorSetup}>
          <Submit className="text-muted hover:text-fg" pendingText="Cancelling…">Cancel setup</Submit>
        </form>
      </div>
    );
  }

  if (p.emailPending) {
    return (
      <div className="card space-y-4 text-sm">
        <form action={emailConfirmAction} className="space-y-2">
          <label className="font-medium" htmlFor="email-setup-code">Enter the 6-digit code we emailed to {p.email}.</label>
          <div className="flex flex-wrap gap-2">
            <CodeInput id="email-setup-code" name="code" className="max-w-40" autoFocus />
            <Submit pendingText="Checking…">Turn on</Submit>
          </div>
          <Result state={emailConfirmState} />
        </form>
        <div className="flex flex-wrap items-center gap-4">
          <form action={emailStartAction}>
            <Submit className="font-medium text-accent hover:underline" pendingText="Sending…">Send a new code</Submit>
          </form>
          <form action={cancelTwoFactorSetup}>
            <Submit className="text-muted hover:text-fg" pendingText="Cancelling…">Cancel setup</Submit>
          </form>
        </div>
        <Result state={emailStartState} />
      </div>
    );
  }

  return (
    <div className="card space-y-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="badge bg-panel text-muted">Off</span>
        <span className="text-muted">Your account is protected by your password only.</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <form action={emailStartAction}>
          <Submit pendingText="Sending code…">Email me codes</Submit>
        </form>
        <form action={beginTwoFactorSetup}>
          <Submit className="btn-ghost" pendingText="Starting…">Use an authenticator app</Submit>
        </form>
      </div>
      <Result state={emailStartState} />
    </div>
  );
}

function CodeInput({ className = "", ...rest }: { name: string; id?: string; className?: string; autoFocus?: boolean }) {
  return (
    <input
      {...rest}
      className={`input font-mono tracking-widest ${className}`}
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="123456"
      maxLength={20}
      required
    />
  );
}

/** Shown once, right after they're created. Only hashes are stored. */
function RecoveryCodes({ codes, message, onDone }: { codes: string[]; message?: string; onDone?: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  const download = () => {
    const url = URL.createObjectURL(new Blob([`Dealer portal recovery codes\nEach code works once.\n\n${text}\n`], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "dealer-portal-recovery-codes.txt" });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-3 rounded-md border border-accent/40 bg-accent/5 p-4">
      {message && <p className="font-medium text-green-700">{message}</p>}
      <p>
        <span className="font-medium">Save these recovery codes now.</span> Each one gets you in once if you lose your phone.
        This is the only time they&apos;ll be shown.
      </p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono sm:grid-cols-5">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-ghost"
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className="btn-ghost" onClick={download}>Download .txt</button>
        {onDone && (
          <button type="button" className="btn" onClick={onDone}>I&apos;ve saved them</button>
        )}
      </div>
    </div>
  );
}

// --- Sessions ---

export function SignOutEverywhereButton() {
  const [done, setDone] = useState(false);
  return (
    <form
      action={async () => {
        await signOutEverywhere();
        setDone(true);
      }}
      className="flex flex-wrap items-center gap-3 text-sm"
    >
      <Submit className="btn-ghost" pendingText="Signing out…">Sign out of all other devices</Submit>
      {done && <span className="text-green-700" role="status">Done. Every other device has been signed out.</span>}
    </form>
  );
}

// --- Login alerts ---

const ALERT_OPTIONS = [
  { name: "alertNewSignIn", title: "Email on new sign-in", description: "When your account is signed in to from a device or network we haven't seen in 90 days." },
  { name: "alertLockout", title: "Failed sign-in attempts", description: "When too many wrong passwords lock your account for a while." },
] as const;
export type LoginAlertPrefs = Record<(typeof ALERT_OPTIONS)[number]["name"], boolean>;

/** Login & security → Login alerts: on/off switches, saved when flipped. */
export function LoginAlertsForm({ prefs }: { prefs: LoginAlertPrefs }) {
  const [state, action] = useActionState(updateLoginAlerts, undefined);
  return (
    <form action={action} className="space-y-1 text-sm">
      <ul className="divide-y divide-line">
        {ALERT_OPTIONS.map((o) => (
          <li key={o.name}>
            <label className="flex cursor-pointer items-start gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{o.title}</span>
                <span className="block text-xs text-muted">{o.description}</span>
              </span>
              <input
                type="checkbox"
                name={o.name}
                defaultChecked={prefs[o.name]}
                onChange={(e) => e.currentTarget.form?.requestSubmit()}
                className="relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-line transition-colors before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
            </label>
          </li>
        ))}
      </ul>
      <Result state={state} />
    </form>
  );
}

// --- Notifications ---

export type NotificationPrefs = Record<"alertNewSignIn" | "alertLockout" | "notifyOrders" | "notifyShipping" | "notifyProducts" | "notifyAnnouncements" | "notifyPromotions", boolean>;

/** One optional email in a category, with its switch. Required emails (security, billing, policy) aren't listed. */
type NotificationItem = { title: string; description: string; pref: keyof NotificationPrefs };

const NOTIFICATION_GROUPS: { title: string; icon: string; description: string; badge?: string; items: NotificationItem[] }[] = [
  {
    title: "Account & security",
    icon: "icon-[lucide--shield-check]",
    description: "Alerts that help keep your account safe.",
    items: [
      { title: "New sign-in alerts", description: "A device or network we haven't seen in 90 days signs in to your account.", pref: "alertNewSignIn" },
      { title: "Account locked", description: "Too many wrong passwords locked your account for a while.", pref: "alertLockout" },
    ],
  },
  {
    title: "Orders & billing",
    icon: "icon-[lucide--receipt-text]",
    description: "Where your orders are.",
    items: [
      { title: "Order confirmations", description: "When you place an order, with its total and any invoice due date.", pref: "notifyOrders" },
      { title: "Shipping updates", description: "When each brand ships its part of your order, with tracking.", pref: "notifyShipping" },
    ],
  },
  {
    title: "Products & announcements",
    icon: "icon-[lucide--megaphone]",
    description: "What's new in the portal and on the shelves.",
    items: [
      { title: "Back in stock", description: "Items you asked us to watch with Notify me.", pref: "notifyProducts" },
      { title: "Portal announcements", description: "New features, tips and how-tos, and planned maintenance.", pref: "notifyAnnouncements" },
    ],
  },
  {
    title: "Marketing & promotions",
    icon: "icon-[lucide--badge-percent]",
    description: "Only if you opt in.",
    badge: "Opt-in",
    items: [{ title: "Offers and newsletters", description: "Special dealer pricing, seasonal sales and our newsletter.", pref: "notifyPromotions" }],
  },
];

/** Every email the portal sends, by category: switches for the optional ones, saved when flipped. */
export function NotificationsForm({ prefs }: { prefs: NotificationPrefs }) {
  const [state, action] = useActionState(updateNotifications, undefined);
  return (
    <form action={action} className="space-y-4 text-sm">
      {NOTIFICATION_GROUPS.map((g, i) => (
        <section key={g.title} className="card space-y-1" aria-labelledby={`notify-${i}`}>
          <div className="flex items-start gap-3 border-b border-line pb-3">
            <span className={`${g.icon} mt-0.5 h-5 w-5 shrink-0 text-accent`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 id={`notify-${i}`} className="font-semibold">{g.title}</h2>
              <p className="text-xs text-muted">{g.description}</p>
            </div>
            {g.badge && <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs text-muted">{g.badge}</span>}
          </div>
          <ul className="divide-y divide-line">
            {g.items.map((o) => (
              <li key={o.title}>
                <label className="flex cursor-pointer items-start gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{o.title}</span>
                    <span className="block text-xs text-muted">{o.description}</span>
                  </span>
                  {/* A switch: a styled checkbox, so it works with the form and keyboard as-is. */}
                  <input
                    type="checkbox"
                    name={o.pref}
                    defaultChecked={prefs[o.pref]}
                    onChange={(e) => e.currentTarget.form?.requestSubmit()}
                    className="relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-line transition-colors before:absolute before:left-0.5 before:top-0.5 before:h-5 before:w-5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-accent checked:before:translate-x-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  />
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Result state={state} />
    </form>
  );
}
