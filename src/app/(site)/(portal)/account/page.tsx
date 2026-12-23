import QRCode from "qrcode";
import { requireSignedIn, twoFactorEnabled, twoFactorSetupRequired } from "@/lib/auth/session";
import { roleLabel } from "@/lib/auth/roles";
import { decryptSecret, otpauthUri } from "@/lib/auth/totp";
import { getSiteSettings } from "@/sanity/content";
import { getTierStatus } from "@/lib/tiers";
import { TierProgress } from "@/components/tier-progress";
import type { User } from "@/lib/db";
import { getPaymentSettings } from "@/lib/portal-data";
import { BUSINESS_TZ, getTermsStatus, type TermsStatus } from "@/lib/invoices";
import { usd } from "@/lib/money";
import {
  AUTO_DEBIT_METHODS, debitDaysAfterShip, hasSignedNet30, isAutoDebitMethod, NET30_AGREEMENT_PATH, NET30_AGREEMENT_READY, NET30_DAYS, SHIP_DATE_DEBIT_TERMS, termsLabel,
} from "@/lib/payment-terms";
import { SavedMethodPanel } from "@/components/saved-method-panel";
import { LicenseRenewalForm, NotificationsForm, PasswordForm, ProfileForm, SignOutEverywhereButton, TwoFactorPanel } from "./forms";

export const metadata = { title: "Your account" };

const fmtDate = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : null;

export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSignedIn();
  // Arriving from the first-sign-in setup screen.
  const justEnabled = (await searchParams)["2fa"] === "enabled" && twoFactorEnabled(user);
  const isDealer = user.role === "dealer";
  const [s, tier, mustSetUp2fa, terms] = await Promise.all([
    getSiteSettings(),
    isDealer ? getTierStatus(user.id) : null,
    twoFactorSetupRequired(user),
    isDealer ? getPaymentSettings().then((p) => getTermsStatus(user, p.enableTerms)) : null,
  ]);

  const byEmail = user.twoFactorMethod === "email";
  // While setting up 2FA with an app (or switching to one from email), show the QR code for the pending secret.
  let setup: { qr: string; secret: string } | null = null;
  if ((!twoFactorEnabled(user) || byEmail) && user.totpPendingSecret) {
    const secret = decryptSecret(user.totpPendingSecret);
    const uri = otpauthUri(secret, user.email, s.portalName ?? "Dealer Portal");
    setup = { qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }), secret: secret.match(/.{1,4}/g)!.join(" ") };
  }

  const sections = [
    ["profile", "Profile"],
    ...(isDealer ? ([["payment-terms", "Payment terms"]] as const) : []),
    ["payment-method", "Saved card"],
    ["notifications", "Notifications"],
    ["password", "Password"],
    ["two-factor", "Two-step verification"],
    ["sessions", "Signed-in devices"],
  ] as const;

  return (
    <div className="grid gap-8 lg:grid-cols-[200px_1fr]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <h1 className="text-2xl font-semibold tracking-tight">Your account</h1>
        <nav className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm lg:flex-col">
          {sections.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="text-muted hover:text-accent">{label}</a>
          ))}
        </nav>
      </aside>

      <div className="max-w-3xl space-y-8">
        {justEnabled && (
          <div role="status" className="flex items-start gap-3 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900">
            <span className="icon-[lucide--shield-check] mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Two-step verification is set up</p>
              <p className="mt-0.5">
                {byEmail
                  ? <>From now on we&apos;ll email you a code each time you sign in. You&apos;re ready to go.</>
                  : <>From now on you&apos;ll enter a code from your authenticator app when you sign in. Save your recovery codes below,
                    then you&apos;re ready to go.</>}
              </p>
              <a href={isDealer ? "/inventory" : "/admin"} className="btn-accent mt-3 inline-flex text-sm">
                <span className="icon-[lucide--arrow-right] h-4 w-4" aria-hidden="true" /> Go to the portal
              </a>
            </div>
          </div>
        )}
        {mustSetUp2fa && (
          <div role="alert" className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span className="icon-[lucide--shield-alert] mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Two-step verification is required</p>
              <p className="mt-0.5">
                Your organization requires two-step verification for {isDealer ? "dealer" : "admin"} accounts. Until it&apos;s on, the
                rest of the portal sends you back here. It takes about a minute: get codes by email, or use an authenticator app
                (Google Authenticator, Microsoft Authenticator, 1Password…).
              </p>
              <a href="/setup-2fa" className="btn-accent mt-3 inline-flex text-sm">
                <span className="icon-[lucide--shield-check] h-4 w-4" aria-hidden="true" /> Set it up now
              </a>
            </div>
          </div>
        )}
        {terms?.approved && (
          <div
            role="status"
            className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${terms.available ? "border-green-300 bg-green-50 text-green-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}
          >
            <span className="icon-[lucide--calendar-check] mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">You&apos;re on {termsLabel(terms.days)} payment terms</p>
              <p className="mt-0.5">
                {terms.available
                  ? <>Choose {termsLabel(terms.days)} at checkout. Each shipment is auto-debited {debitDaysAfterShip(terms.days)} days after its ship date.</>
                  : <>{terms.reason} <a href="/billing" className="font-medium underline">Go to Billing</a></>}
              </p>
              <a href="#payment-terms" className="mt-1 inline-block font-medium underline">See your payment terms</a>
            </div>
          </div>
        )}
        <section id="profile" className="scroll-mt-24 space-y-4">
          <h2 className="text-lg font-semibold">Profile</h2>
          <div className="card grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {/* First and last name, as saved by the form below. */}
            <Fact label="Name" value={user.name} />
            <Fact label="Email" value={user.email} />
            <Fact label="Account" value={roleLabel(user.role)} />
            {isDealer && (
              <>
                <Fact label="FFL" value={user.fflNumber && `${user.fflNumber}${user.fflExpires ? ` · expires ${fmtDate(user.fflExpires)}` : ""}`} />
                <Fact
                  label="SOT"
                  value={user.sotVerified ? `Verified${user.sotExpires ? ` · expires ${fmtDate(user.sotExpires)}` : ""}` : user.sotExpires ? `Being checked · expires ${fmtDate(user.sotExpires)}` : "Not on file"}
                />
                <LicenseRenewalForm hasSot={Boolean(user.sotExpires || user.sotVerified)} />
              </>
            )}
            <p className="text-xs text-muted sm:col-span-2">
              To change your email{isDealer && " or license number"}, contact us{s.supportEmail && ` at ${s.supportEmail}`}.
            </p>
          </div>
          {tier && <TierProgress status={tier} />}
          <ProfileForm name={user.name} phone={user.phone ?? ""} address={user.shippingAddress ?? null} />
        </section>

        {isDealer && terms && (
          <section id="payment-terms" className="scroll-mt-24 space-y-4">
            <h2 className="text-lg font-semibold">Payment terms</h2>
            <PaymentTermsCard user={user} terms={terms} supportEmail={s.supportEmail ?? null} />
          </section>
        )}

        {/* Every account, admins included (an admin can order too). */}
        <section id="payment-method" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Saved card</h2>
            <p className="text-sm text-muted">Save the card (or bank account) we charge for your orders, or replace the one on file.</p>
          </div>
          {mustSetUp2fa ? (
            // The payment API needs a fully set-up account, so the form would only fail.
            <p className="card text-sm text-muted">Set up two-step verification first, then you can save a card here.</p>
          ) : (
            <SavedMethodPanel user={user} />
          )}
        </section>

        <section id="notifications" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Notifications</h2>
            <p className="text-sm text-muted">Choose which emails we send to {user.email}. Changes save as soon as you flip a switch.</p>
          </div>
          <NotificationsForm prefs={{ notifyOrders: user.notifyOrders, notifyProducts: user.notifyProducts, notifyPromotions: user.notifyPromotions }} />
        </section>

        <section id="password" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Password</h2>
            <p className="text-sm text-muted">
              {user.passwordChangedAt ? `Last changed ${fmtDate(user.passwordChangedAt)}.` : "Use at least 10 characters."} Changing it signs you out on other devices.
            </p>
          </div>
          <PasswordForm />
        </section>

        <section id="two-factor" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Two-step verification</h2>
            <p className="text-sm text-muted">
              Ask for a code when you sign in, emailed to you or from an authenticator app (Google Authenticator, Microsoft
              Authenticator, 1Password, Authy…), so a stolen password alone can&apos;t get into your account.
            </p>
          </div>
          <TwoFactorPanel
            enabled={twoFactorEnabled(user)}
            method={byEmail ? "email" : "app"}
            emailPending={byEmail && !twoFactorEnabled(user)}
            email={user.email}
            enabledOn={fmtDate(user.totpEnabledAt)}
            codesLeft={user.recoveryCodeHashes?.length ?? 0}
            setup={setup}
          />
        </section>

        <section id="sessions" className="scroll-mt-24 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Signed-in devices</h2>
            <p className="text-sm text-muted">
              Signed in on a shared or lost computer? Sign out everywhere else. You&apos;ll stay signed in here.
            </p>
          </div>
          <div className="card">
            <SignOutEverywhereButton />
          </div>
        </section>
      </div>
    </div>
  );
}

/** A moment in time (signed, requested, agreed), as a calendar day in the business's time zone, like invoice due dates. */
const fmtWhen = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: BUSINESS_TZ }) : null);

/**
 * The dealer's payment terms: the method on file for auto-debit, and where they stand on Net 30
 * (not requested, requested and waiting, or approved), with the agreement they signed.
 */
function PaymentTermsCard({ user, terms, supportEmail }: { user: User; terms: TermsStatus; supportEmail: string | null }) {
  const onTerms = user.paymentTermsDays !== null;
  const requested = !onTerms && user.net30RequestedAt !== null;
  const signed = hasSignedNet30(user);
  const signedOlder = !signed && Boolean(user.net30SignedName);
  // When it was signed: the checkout signing date, or (signed at signup) when the request was sent.
  const signedOn = fmtWhen(user.net30SignedAt ?? user.net30RequestedAt);

  const badge = onTerms
    ? terms.approved
      ? terms.available
        ? { text: "Active", cls: "bg-green-100 text-green-800" }
        : { text: "Paused", cls: "bg-amber-100 text-amber-900" }
      : { text: "Unavailable", cls: "bg-panel text-muted" }
    : requested
      ? { text: "Awaiting approval", cls: "bg-sky-100 text-sky-800" }
      : null;

  return (
    <div className="card space-y-3 text-sm">
      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <Fact label="Payment method on file" value={isAutoDebitMethod(user.autoDebitMethod) ? AUTO_DEBIT_METHODS[user.autoDebitMethod] : null} />
        <Fact label="Auto-debit agreed" value={fmtWhen(user.autoDebitAgreedAt)} />
        <p className="sm:col-span-2">
          <span className="text-muted">Terms: </span>
          <span className="font-medium">{onTerms ? termsLabel(user.paymentTermsDays!) : `Net ${NET30_DAYS} ${requested ? "requested" : "not requested"}`}</span>
          {badge && <span className={`badge ml-2 ${badge.cls}`}>{badge.text}</span>}
        </p>
        {requested && <Fact label={`Net ${NET30_DAYS} requested`} value={fmtWhen(user.net30RequestedAt)} />}
        {onTerms && terms.approved && terms.creditLimit !== null && (
          <Fact label="Credit available" value={`${usd(Math.max(0, terms.creditLimit - terms.owed))} of ${usd(terms.creditLimit)}`} />
        )}
      </div>

      {/* How they're debited right now. */}
      <p className="text-muted">
        {onTerms && terms.approved
          ? `Each shipment is auto-debited ${debitDaysAfterShip(terms.days)} days after its ship date, for that shipment's items only.`
          : SHIP_DATE_DEBIT_TERMS}
        {requested && ` Once Net ${NET30_DAYS} is approved, each shipment is auto-debited ${debitDaysAfterShip(NET30_DAYS)} days after it ships instead.`}
      </p>
      {onTerms && terms.approved && !terms.available && terms.reason && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">
          {terms.reason} <a href="/billing" className="font-medium underline">Go to Billing</a>
        </p>
      )}
      {onTerms && !terms.approved && <p className="text-muted">Ordering on terms is turned off for now. Contact us if you have questions.</p>}

      {/* The Net 30 agreement. */}
      {(onTerms || requested || user.net30SignedName) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-t border-line pt-3">
          <p className="flex items-start gap-2">
            <span className="icon-[lucide--file-signature] mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <span>
              {signed ? (
                <>
                  Net {NET30_DAYS} agreement signed by <strong>{user.net30SignedName}</strong>
                  {user.net30SignerTitle ? `, ${user.net30SignerTitle}` : ""}
                  {signedOn ? ` on ${signedOn}` : ""}.
                </>
              ) : signedOlder ? (
                <>You signed an earlier version of the Net {NET30_DAYS} agreement{signedOn ? ` on ${signedOn}` : ""}. You&apos;ll be asked to sign the current version at your next order on terms.</>
              ) : (
                <>You haven&apos;t signed the Net {NET30_DAYS} agreement yet. You&apos;ll be asked to sign it at your first order on terms.</>
              )}
            </span>
          </p>
          {NET30_AGREEMENT_READY && (
            <a href={NET30_AGREEMENT_PATH} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
              <span className="icon-[lucide--file-text] h-4 w-4" aria-hidden="true" /> View agreement (PDF)
            </a>
          )}
        </div>
      )}
      {!onTerms && !requested && (
        <p className="text-xs text-muted">Want Net {NET30_DAYS} terms? Contact us{supportEmail ? ` at ${supportEmail}` : ""}.</p>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <p>
      <span className="text-muted">{label}: </span>
      <span className="font-medium">{value || "—"}</span>
    </p>
  );
}
