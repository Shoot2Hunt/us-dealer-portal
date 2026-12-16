import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { and, eq, isNull } from "drizzle-orm";
import { db, users } from "@/lib/db";
import { requireSignedIn, twoFactorEnabled } from "@/lib/auth/session";
import { decryptSecret, encryptSecret, newTotpSecret, otpauthUri } from "@/lib/auth/totp";
import { getSiteSettings } from "@/sanity/content";
import { logout } from "../actions";
import { SetupForm } from "./form";

export const metadata = { title: "Set up two-step verification" };

/**
 * First sign-in: the QR code is on screen straight away. Until it's done, every portal page sends
 * people back here (requireUser), so closing the tab doesn't skip it.
 */
export default async function SetupTwoFactorPage() {
  const user = await requireSignedIn();
  if (twoFactorEnabled(user)) redirect("/account#two-factor");

  // Reuse a pending secret so a reload keeps the same QR code (an app that already scanned it still works).
  let pending = user.totpPendingSecret;
  if (!pending) {
    const [row] = await db()
      .update(users)
      .set({ totpPendingSecret: encryptSecret(newTotpSecret()) })
      .where(and(eq(users.id, user.id), isNull(users.totpPendingSecret)))
      .returning({ secret: users.totpPendingSecret });
    pending =
      row?.secret ??
      // Another request made one first: use theirs.
      (await db().select({ secret: users.totpPendingSecret }).from(users).where(eq(users.id, user.id)))[0]?.secret ??
      null;
  }
  if (!pending) redirect("/login");

  const s = await getSiteSettings();
  const secret = decryptSecret(pending);
  const qr = await QRCode.toDataURL(otpauthUri(secret, user.email, s.portalName ?? "Dealer Portal"), { margin: 1, width: 220 });
  const firstName = user.name?.trim().split(/\s+/)[0];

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
            <summary className="cursor-pointer hover:text-ink">Can&apos;t scan it?</summary>
            <p className="mt-1">Enter this key in the app instead:</p>
            <code className="mt-1 inline-block select-all rounded bg-panel px-2 py-1 font-mono text-ink">
              {secret.match(/.{1,4}/g)!.join(" ")}
            </code>
          </details>
        </li>
        <li>
          <p className="font-medium">
            <span className="mr-1.5 text-accent">2.</span> Enter the 6-digit code the app shows
          </p>
          <SetupForm />
        </li>
      </ol>

      <form action={logout} className="mt-6 border-t border-line pt-4 text-sm text-muted">
        Signed in as <span className="font-medium text-ink">{user.email}</span>.{" "}
        <button className="font-medium text-accent hover:underline">Sign out</button>
      </form>
    </>
  );
}
