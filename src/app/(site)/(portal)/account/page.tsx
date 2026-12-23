import Link from "next/link";
import QRCode from "qrcode";
import { MIN_PASSWORD_LENGTH, requireSignedIn, twoFactorEnabled, twoFactorSetupRequired } from "@/lib/auth/session";
import { roleLabel } from "@/lib/auth/roles";
import { decryptSecret, otpauthUri } from "@/lib/auth/totp";
import { getSiteSettings } from "@/sanity/content";
import { getTierStatus } from "@/lib/tiers";
import { TierProgress } from "@/components/tier-progress";
import type { User } from "@/lib/db";
import { getPaymentSettings, getSecuritySettings } from "@/lib/portal-data";
import { BUSINESS_TZ, getTermsStatus, type TermsStatus } from "@/lib/invoices";
import { usd } from "@/lib/money";
import {
  AUTO_DEBIT_METHODS, debitDaysAfterShip, hasSignedNet30, isAutoDebitMethod, NET30_AGREEMENT_PATH, NET30_AGREEMENT_READY, NET30_DAYS, SHIP_DATE_DEBIT_TERMS, termsLabel,
} from "@/lib/payment-terms";
import { SavedMethodPanel } from "@/components/saved-method-panel";
import { logout } from "@/app/(site)/(auth)/actions";
import { EmailChangeForm, LicenseRenewalForm, NotificationsForm, ProfileForm, TwoFactorPanel } from "./forms";
import { AccountOrders, type OrdersView } from "./account-orders";
import { OldAnchorRedirect } from "./old-anchor-redirect";
import { SavedItems } from "./saved-items";
import { FrequentItemsView } from "./frequent-items-view";
import { getFrequentItems } from "@/lib/frequent-items";
import { SecuritySection } from "./security-section";
import { recentActivity } from "@/lib/access-log";
import { headers } from "next/headers";

export const metadata = { title: "Your account" };

const fmtDate = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : null;

type Tab = "orders" | "frequent" | "profile" | "security" | "payments" | "archived" | "saved" | "notifications";
const TABS: { id: Tab; label: string; icon: string; dealerOnly?: boolean }[] = [
  { id: "orders", label: "My orders", icon: "icon-[lucide--truck]", dealerOnly: true },
  { id: "frequent", label: "Frequently purchased", icon: "icon-[lucide--repeat]", dealerOnly: true },
  { id: "profile", label: "Profile & address", icon: "icon-[lucide--map-pin]" },
  { id: "security", label: "Login & security", icon: "icon-[lucide--lock]" },
  { id: "payments", label: "Payments", icon: "icon-[lucide--credit-card]" },
  { id: "archived", label: "Archived orders", icon: "icon-[lucide--archive]", dealerOnly: true },
  { id: "saved", label: "Saved items", icon: "icon-[lucide--heart]" },
  { id: "notifications", label: "Notifications", icon: "icon-[lucide--bell]" },
];

/** The icon tile in the sidebar: a small rounded square, accent icon. */
function Tile({ icon }: { icon: string }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-accent shadow-xs">
      <span className={`${icon} h-4.5 w-4.5`} aria-hidden="true" />
    </span>
  );
}

const navItem =
  "flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-fg transition-colors hover:bg-panel aria-[current=page]:bg-accent-soft aria-[current=page]:font-medium aria-[current=page]:text-accent-dark";

/**
 * Your account: a sidebar of sections (orders, profile, security, payments, notifications) and
 * the chosen one on the right, picked by ?tab= so each section has its own link.
 */
export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireSignedIn();
  const sp = await searchParams;
  // Arriving from the first-sign-in setup screen.
  const justEnabled = sp["2fa"] === "enabled" && twoFactorEnabled(user);
  const isDealer = user.role === "dealer";
  const [s, mustSetUp2fa] = await Promise.all([getSiteSettings(), twoFactorSetupRequired(user)]);

  const tabs = TABS.filter((t) => !t.dealerOnly || isDealer);
  const asked = tabs.find((t) => t.id === sp.tab)?.id;
  // 2FA to set up (or just set up): straight to Login & security. Otherwise dealers start on their orders.
  const tab: Tab = asked ?? (mustSetUp2fa || justEnabled ? "security" : isDealer ? "orders" : "profile");
  const view: OrdersView = sp.view === "unpaid" || sp.view === "all" ? sp.view : "current";

  // Only what the open section needs.
  const [tier, terms] = await Promise.all([
    isDealer && tab === "profile" ? getTierStatus(user.id) : null,
    isDealer && (tab === "payments" || tab === "orders") ? getPaymentSettings().then((p) => getTermsStatus(user, p.enableTerms)) : null,
  ]);

  // Login & security: this account's recent sign-in activity, and this browser, to mark "This device".
  const [activity, h] = tab === "security" ? await Promise.all([recentActivity(user.id).catch(() => []), headers()]) : [[], null];
  const current = h ? { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null, userAgent: h.get("user-agent") } : null;

  // The password rules from Studio → Security, for the strength meter (same rules the server checks).
  const passwordPolicy =
    tab === "security"
      ? await getSecuritySettings().then((p) => ({ min: Math.max(MIN_PASSWORD_LENGTH, p.passwordMinLength), blockCommon: p.blockCommonPasswords, email: user.email }))
      : null;

  const byEmail = user.twoFactorMethod === "email";
  // While setting up 2FA with an app (or switching to one from email), show the QR code for the pending secret.
  let setup: { qr: string; secret: string } | null = null;
  if (tab === "security" && (!twoFactorEnabled(user) || byEmail) && user.totpPendingSecret) {
    const secret = decryptSecret(user.totpPendingSecret);
    const uri = otpauthUri(secret, user.email, s.portalName ?? "Dealer Portal");
    setup = { qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }), secret: secret.match(/.{1,4}/g)!.join(" ") };
  }

  return (
    <div className="space-y-8">
      {/* Old links (emails, bookmarks) to #two-factor and the like open the right section. */}
      <OldAnchorRedirect hasTab={Boolean(asked)} />
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Your Account</h1>
        <p className="mt-1 text-muted">
          {user.name}, Email: {user.email}
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[250px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <nav aria-label="Your account" className="grid gap-1 text-[15px] sm:grid-cols-2 lg:grid-cols-1">
            {tabs.map((t) => (
              <Link key={t.id} href={`/account?tab=${t.id}`} aria-current={tab === t.id ? "page" : undefined} className={navItem}>
                <Tile icon={t.icon} /> {t.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 grid gap-1 border-t border-line pt-4 text-[15px] sm:grid-cols-2 lg:grid-cols-1">
            <Link href="/contact" className={navItem}>
              <Tile icon="icon-[lucide--message-circle-more]" /> Customer support
            </Link>
            <form action={logout}>
              <button className={`${navItem} text-left`}>
                <Tile icon="icon-[lucide--log-out]" /> Log out
              </button>
            </form>
          </div>
        </aside>

        {/* Saved items has its own list column, so it gets more room. */}
        <div className={`min-w-0 space-y-6 ${tab === "saved" ? "max-w-6xl" : "max-w-4xl"}`}>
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

          {tab === "orders" && (
            <>
              {terms?.approved && !terms.available && terms.reason && (
                <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <span className="icon-[lucide--calendar-x] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{terms.reason} <Link href="/billing" className="font-medium underline">Go to Billing</Link></span>
                </p>
              )}
              <AccountOrders user={user} view={view} />
            </>
          )}

          {tab === "frequent" && (
            <section className="space-y-4">
              <div>
                <h2 className="text-xl font-semibold">Frequently purchased</h2>
                <p className="text-sm text-muted">What you order most, at today&apos;s prices. Add to Cart puts in about what you usually order.</p>
              </div>
              <FrequentItemsView
                rows={(await getFrequentItems(user)).map((r) => ({ ...r, lastOrdered: r.lastOrdered.toISOString() }))}
              />
            </section>
          )}

          {tab === "archived" && (
            <section className="space-y-4">
              <div>
                <h2 className="text-xl font-semibold">Archived orders</h2>
                <p className="text-sm text-muted">Orders you archived from My orders. Restore one to move it back.</p>
              </div>
              <AccountOrders user={user} view="archived" />
            </section>
          )}

          {tab === "saved" && (
            <section className="space-y-4">
              <div>
                <h2 className="text-xl font-semibold">Saved items</h2>
                <p className="text-sm text-muted">Products you saved with the heart, at your current prices.</p>
              </div>
              <SavedItems user={user} listParam={typeof sp.list === "string" ? sp.list : undefined} />
            </section>
          )}

          {tab === "profile" && (
            <section id="profile" className="space-y-4">
              <h2 className="text-xl font-semibold">Profile &amp; address</h2>
              <div className="card grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {/* First and last name, as saved by the form below. */}
                <Fact label="Name" value={user.name} />
                <EmailChangeForm
                  email={user.email}
                  pending={
                    user.pendingEmail && user.pendingEmailExpires && user.pendingEmailExpires > new Date()
                      ? { email: user.pendingEmail, expires: user.pendingEmailExpires.toLocaleString("en-US", { timeZone: BUSINESS_TZ, dateStyle: "medium", timeStyle: "short" }) }
                      : null
                  }
                />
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
                {isDealer && (
                  <p className="text-xs text-muted sm:col-span-2">
                    To change your license number, contact us{s.supportEmail && ` at ${s.supportEmail}`}.
                  </p>
                )}
              </div>
              {tier && <TierProgress status={tier} />}
              <ProfileForm name={user.name} phone={user.phone ?? ""} address={user.shippingAddress ?? null} />
            </section>
          )}

          {tab === "security" && (
            <SecuritySection
              user={user}
              activity={activity}
              current={current}
              supportEmail={s.supportEmail ?? null}
              passwordPolicy={passwordPolicy!}
              twoFactor={
                <TwoFactorPanel
                  enabled={twoFactorEnabled(user)}
                  method={byEmail ? "email" : "app"}
                  emailPending={byEmail && !twoFactorEnabled(user)}
                  email={user.email}
                  enabledOn={fmtDate(user.totpEnabledAt)}
                  codesLeft={user.recoveryCodeHashes?.length ?? 0}
                  setup={setup}
                />
              }
            />
          )}

          {tab === "payments" && (
            <>
              {/* Every account, admins included (an admin can order too). */}
              <section id="payment-method" className="scroll-mt-24 space-y-4">
                <div>
                  <h2 className="text-xl font-semibold">Saved card</h2>
                  <p className="text-sm text-muted">Save the card (or bank account) we charge for your orders, or replace the one on file. You can pay with it at checkout.</p>
                </div>
                {mustSetUp2fa ? (
                  // The payment API needs a fully set-up account, so the form would only fail.
                  <p className="card text-sm text-muted">Set up two-step verification first, then you can save a card here.</p>
                ) : (
                  <SavedMethodPanel user={user} />
                )}
              </section>

              {isDealer && terms && (
                <section id="payment-terms" className="scroll-mt-24 space-y-4">
                  <h2 className="text-xl font-semibold">Payment terms</h2>
                  <PaymentTermsCard user={user} terms={terms} supportEmail={s.supportEmail ?? null} />
                </section>
              )}
            </>
          )}

          {tab === "notifications" && (
            <section id="notifications" className="space-y-4">
              <div>
                <h2 className="text-xl font-semibold">Notifications</h2>
                <p className="text-sm text-muted">Choose which emails we send to {user.email}. Changes save as soon as you flip a switch.</p>
              </div>
              <NotificationsForm
                prefs={{
                  alertNewSignIn: user.alertNewSignIn,
                  alertLockout: user.alertLockout,
                  notifyOrders: user.notifyOrders,
                  notifyShipping: user.notifyShipping,
                  notifyProducts: user.notifyProducts,
                  notifyAnnouncements: user.notifyAnnouncements,
                  notifyPromotions: user.notifyPromotions,
                }}
              />
            </section>
          )}
        </div>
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
