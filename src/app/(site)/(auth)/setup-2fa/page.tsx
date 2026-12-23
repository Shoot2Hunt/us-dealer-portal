import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { requireSignedIn, twoFactorEnabled } from "@/lib/auth/session";
import { decryptSecret, otpauthUri } from "@/lib/auth/totp";
import { EMAIL_CODE_MINUTES } from "@/lib/auth/email-code";
import { beginTwoFactorSetup, cancelTwoFactorSetup } from "@/app/(site)/(portal)/account/actions";
import { getSiteSettings } from "@/sanity/content";
import { logout } from "../actions";
import { EmailStartForm, SetupForm } from "./form";

export const metadata = { title: "Set up two-step verification" };

/**
 * First sign-in: choose how to get codes (by email, or an authenticator app), then confirm with one.
 * Until it's done, every portal page sends people back here (requireUser), so closing the tab
 * doesn't skip it.
 */
export default async function SetupTwoFactorPage() {
  const user = await requireSignedIn();
  if (twoFactorEnabled(user)) redirect("/account?tab=security#two-factor");

  const firstName = user.name?.trim().split(/\s+/)[0];
  const appPending = user.totpPendingSecret;
  const emailPending = !appPending && user.twoFactorMethod === "email";

  let body: React.ReactNode;
  if (appPending) {
    const s = await getSiteSettings();
    const secret = decryptSecret(appPending);
    const qr = await QRCode.toDataURL(otpauthUri(secret, user.email, s.portalName ?? "Dealer Portal"), { margin: 1, width: 220 });
    body = (
      <>
        <ol className="mt-5 space-y-5 text-sm">
          <li>
            <p className="font-medium">
              <span className="mr-1.5 text-accent">1.</span> Scan this code with an authenticator app
            </p>
            <p className="mt-0.5 text-muted">Google Authenticator, Microsoft Authenticator, 1Password, Authy…</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qr}
              alt="QR code for your authenticator app"
              width={200}
              height={200}
              className="mx-auto mt-3 rounded-lg border border-line bg-white p-1"
            />
            <details className="mt-2 text-center text-muted">
              <summary className="cursor-pointer hover:text-fg">Can&apos;t scan it?</summary>
              <p className="mt-1">Enter this key in the app instead:</p>
              <code className="mt-1 inline-block select-all rounded bg-panel px-2 py-1 font-mono text-fg">
                {secret.match(/.{1,4}/g)!.join(" ")}
              </code>
            </details>
          </li>
          <li>
            <p className="font-medium">
              <span className="mr-1.5 text-accent">2.</span> Enter the 6-digit code the app shows
            </p>
            <SetupForm method="app" />
          </li>
        </ol>
        <BackToChoice />
      </>
    );
  } else if (emailPending) {
    body = (
      <>
        <div className="mt-5 space-y-2 text-sm">
          <p className="font-medium">Enter the 6-digit code we emailed to {user.email}</p>
          <p className="text-muted">It expires in {EMAIL_CODE_MINUTES} minutes. Not there? Check your spam folder.</p>
          <SetupForm method="email" />
          <EmailStartForm resend />
        </div>
        <BackToChoice />
      </>
    );
  } else {
    body = (
      <div className="mt-5 space-y-3 text-sm">
        <p className="font-medium">How would you like to get your sign-in codes?</p>
        <div className="rounded-lg border border-line p-4">
          <p className="flex items-center gap-2 font-medium">
            <span className="icon-[lucide--mail] h-4 w-4 text-accent" aria-hidden="true" /> Email me a code
          </p>
          <p className="mt-1 text-muted">Nothing to install. Each time you sign in, we email a code to {user.email}.</p>
          <EmailStartForm />
        </div>
        <div className="rounded-lg border border-line p-4">
          <p className="flex items-center gap-2 font-medium">
            <span className="icon-[lucide--smartphone] h-4 w-4 text-accent" aria-hidden="true" /> Use an authenticator app
            <span className="badge bg-green-100 text-green-800">Most secure</span>
          </p>
          <p className="mt-1 text-muted">Google Authenticator, Microsoft Authenticator, 1Password, Authy… Works even if your email is compromised.</p>
          <form action={beginTwoFactorSetup} className="mt-3">
            <button className="btn-ghost w-full">Set up an app</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent">
          <span className="icon-[lucide--shield-check] h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-lg font-semibold">{firstName ? `Welcome, ${firstName}` : "Welcome"}</h1>
          <p className="text-sm text-muted">One last step: protect your account with two-step verification.</p>
        </div>
      </div>

      {body}

      <form action={logout} className="mt-6 border-t border-line pt-4 text-sm text-muted">
        Signed in as <span className="font-medium text-fg">{user.email}</span>.{" "}
        <button className="font-medium text-accent hover:underline">Sign out</button>
      </form>
    </>
  );
}

function BackToChoice() {
  return (
    <form action={cancelTwoFactorSetup} className="mt-4 text-center text-sm">
      <button className="text-muted hover:text-fg hover:underline">← Choose a different way</button>
    </form>
  );
}
