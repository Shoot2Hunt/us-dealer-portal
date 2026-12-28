import Link from "next/link";
import { requireCapability } from "@/lib/auth/session";
import { authnetEnv, checkMerchant, merchantEnvNames, merchantSetup, type MerchantCheck } from "@/lib/authnet";
import { getBrands } from "@/sanity/content";
import { getPaymentSettings, type PaymentSettings } from "@/lib/portal-data";
import { storeName, STORES } from "@/lib/woo/stores";
import { feeLabel } from "@/lib/card-fee";

export const metadata = { title: "Payment accounts" };

/** Plain-English hints for the Authorize.net errors people actually hit during setup. */
const HINTS: Record<string, string> = {
  E00007: "The API Login ID or Transaction Key is wrong. A common cause is sandbox keys with AUTHNET_ENV=production (or live keys without it). A new Transaction Key also replaces the old one.",
  E00008: "The account is inactive. Check its status in the Authorize.net Merchant Interface.",
  E00124: "The access token is invalid or expired.",
};

type Check = { label: string; ok: boolean | null; detail?: string };

/** The checks for one Authorize.net account. */
function accountChecks(setup: ReturnType<typeof merchantSetup>, names: ReturnType<typeof merchantEnvNames>, merchant: MerchantCheck | null, settings: PaymentSettings, live: boolean): Check[] {
  const checks: Check[] = [
    { label: `API Login ID (${names.apiLoginId})`, ok: setup.apiLoginId },
    { label: `Transaction Key (${names.transactionKey})`, ok: setup.transactionKey },
    { label: `Public Client Key (${names.clientKey})`, ok: setup.clientKey },
    {
      label: "Connects to Authorize.net",
      ok: merchant ? merchant.ok : null,
      detail: merchant
        ? merchant.ok
          ? `${merchant.merchantName ?? "Account"}${merchant.gatewayId ? ` · gateway ${merchant.gatewayId}` : ""}`
          : `${merchant.error}${merchant.code ? ` (${merchant.code})` : ""}${merchant.code && HINTS[merchant.code] ? ` ${HINTS[merchant.code]}` : ""}`
        : "Add the API Login ID and Transaction Key first.",
    },
  ];
  if (merchant?.ok) {
    checks.push(
      {
        label: "Public Client Key matches this account",
        ok: merchant.clientKeyMatches,
        detail:
          merchant.clientKeyMatches === false
            ? "It belongs to a different account or is out of date. Copy it again from Account → Settings → Security Settings → Manage Public Client Key."
            : merchant.clientKeyMatches === null
              ? "Couldn't compare: generate a Public Client Key in Authorize.net first."
              : undefined,
      },
      {
        label: "Account is processing real transactions",
        ok: live ? !merchant.isTestMode : null,
        detail: live
          ? merchant.isTestMode
            ? "The live account is in Test Mode, so nothing is actually charged. Turn it off under Account → Settings → Test Mode."
            : undefined
          : "Sandbox: no real money moves. Use the test cards below.",
      },
      { label: "Accepts credit cards", ok: merchant.acceptsCards, detail: merchant.paymentMethods.join(", ") || undefined },
      {
        label: "Accepts eCheck (ACH)",
        ok: settings.enableAch ? merchant.acceptsEcheck : merchant.acceptsEcheck || null,
        detail: !merchant.acceptsEcheck
          ? settings.enableAch
            ? "ACH is turned on in Settings → Payment options, but eCheck.Net isn't enabled on this account. Apply for it with Authorize.net, or turn ACH off there."
            : "Not enabled yet. ACH is off in Settings → Payment options, so that's fine: apply for eCheck.Net with Authorize.net, then turn ACH on."
          : settings.enableAch
            ? undefined
            : "Ready. Turn ACH on in Settings → Payment options when you want to offer it.",
      },
    );
  }
  return checks;
}

/**
 * Admin → Payments: each brand's own Authorize.net account. Brands with all three keys take
 * card (and ACH, once on) for their share of an order; the others take checks and invoicing.
 */
export default async function PaymentsSetupPage() {
  await requireCapability("payments.view");
  const [settings, brands] = await Promise.all([getPaymentSettings(), getBrands()]);
  const live = authnetEnv() === "production";
  const legacy = merchantSetup(null);

  const accounts = await Promise.all(
    STORES.map(async (s) => {
      const setup = merchantSetup(s.key);
      const names = merchantEnvNames(s.key);
      const anyKey = setup.apiLoginId || setup.transactionKey || setup.clientKey;
      const merchant = setup.apiLoginId && setup.transactionKey ? await checkMerchant(setup.merchant) : null;
      const checks = anyKey ? accountChecks(setup, names, merchant, settings, live) : [];
      const healthy = setup.ready && checks.every((c) => c.ok !== false);
      return { key: s.key, name: brands.find((b) => b.storeKey === s.key)?.name ?? storeName(s.key), setup, names, anyKey, checks, healthy };
    }),
  );
  const ready = accounts.filter((a) => a.healthy);
  const cron: Check = {
    label: "Cron secret for ACH settlement checks (CRON_SECRET)",
    ok: Boolean(process.env.CRON_SECRET),
    detail: process.env.CRON_SECRET ? undefined : "Without it the hourly job that releases orders once an eCheck settles can't run.",
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Payment accounts</h1>
        <span className={`badge ${live ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}>{live ? "LIVE: real charges" : "SANDBOX: test mode"}</span>
        <span className={`badge ${ready.length ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
          {ready.length ? `${ready.length} of ${accounts.length} brands take card${settings.enableAch ? " & ACH" : ""}` : "No brand takes card payments yet"}
        </span>
      </div>
      <p className="text-sm text-muted">
        Each brand has its own Authorize.net account, so its share of an order is charged straight to that company and shows as a
        separate charge for the dealer. Brands without an account set up take mailed checks and invoicing only. Card and bank details
        are turned into a one-time token in the dealer&apos;s browser (Accept.js) and never touch this server. This page checks every
        connection each time it loads.
      </p>

      <section className="card grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <p className="text-muted">Credit cards</p>
          <p className="font-semibold">{settings.enableCard ? "On" : "Off"}</p>
        </div>
        <div>
          <p className="text-muted">Card fee</p>
          <p className="font-semibold">{settings.cardFeePercent > 0 ? `${feeLabel(settings.cardFeePercent)} added to card payments` : "None"}</p>
        </div>
        <div>
          <p className="text-muted">ACH (eCheck)</p>
          <p className="font-semibold">{settings.enableAch ? "On" : "Off (ready to turn on)"}</p>
        </div>
        <p className="text-xs text-muted sm:col-span-3">Change these in <Link href="/admin/settings/payment-options" className="text-accent hover:underline">Payment options</Link>.</p>
      </section>

      {accounts.map((a) => (
        <section key={a.key} className="card space-y-3 p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
            <h2 className="text-lg font-semibold">{a.name}</h2>
            {a.healthy ? (
              <span className="badge bg-green-100 text-green-800">Taking card{settings.enableAch ? " & ACH" : ""}</span>
            ) : a.anyKey ? (
              <span className="badge bg-red-100 text-red-800">Needs attention</span>
            ) : (
              <span className="badge bg-panel text-muted">Not set up: checks &amp; invoicing only</span>
            )}
          </div>
          {a.anyKey ? (
            <div className="divide-y divide-line border-t border-line">
              {a.checks.map((c) => <CheckRow key={c.label} c={c} />)}
            </div>
          ) : (
            <p className="px-5 pb-4 text-sm text-muted">
              Dealers pay for {a.name} items by check or invoice. To take cards, add{" "}
              <span className="font-mono text-xs">{a.names.apiLoginId}</span>, <span className="font-mono text-xs">{a.names.transactionKey}</span> and{" "}
              <span className="font-mono text-xs">{a.names.clientKey}</span>.
            </p>
          )}
        </section>
      ))}

      <section className="card divide-y divide-line p-0">
        <CheckRow c={cron} />
        {legacy.ready && (
          <CheckRow
            c={{
              label: "Old shared account (NEXT_PUBLIC_AUTHNET_*)",
              ok: null,
              detail: "No longer used for new payments. Keep it until every payment made through it has settled or been refunded, so they can still be voided and checked.",
            }}
          />
        )}
      </section>

      <section className="card space-y-3 text-sm">
        <h2 className="text-lg font-semibold">Setting up a brand</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            Sign in to <strong>that brand&apos;s</strong> Authorize.net Merchant Interface (for testing, a free sandbox account at{" "}
            <span className="font-mono">developer.authorize.net</span>; one per brand).
          </li>
          <li>
            <strong>Account → Settings → Security Settings → API Credentials &amp; Keys:</strong> copy the <strong>API Login ID</strong>, then create a
            new <strong>Transaction Key</strong> (creating one disables the old one).
          </li>
          <li>
            On the same Security Settings page open <strong>Manage Public Client Key</strong>, generate one and copy it.
          </li>
          <li>
            Add them in Vercel → Settings → Environment Variables (and <span className="font-mono">.env.local</span> for local testing), using that
            brand&apos;s names, for example:
            <pre className="mt-2 overflow-x-auto rounded-md bg-panel p-3 font-mono text-xs">{[...STORES.flatMap((s) => {
              const n = merchantEnvNames(s.key);
              return [`# ${s.name}`, `${n.apiLoginId}=…`, `${n.transactionKey}=…`, `${n.clientKey}=…`, ""];
            }), `AUTHNET_ENV=sandbox        # "production" only for live keys (all brands)`, `CRON_SECRET=…              # any long random string`].join("\n")}</pre>
            Use sandbox keys for Preview/Development and live keys only for Production. Redeploy after changing them.
          </li>
          <li>
            For ACH, each live account needs <strong>eCheck.Net</strong> enabled (an application through Authorize.net). Then turn ACH on in Settings →
            Payment options.
          </li>
          <li>
            <strong>Card fee:</strong> before charging one, tell each brand&apos;s merchant provider. Card networks cap surcharges (Visa at 3%), don&apos;t
            allow them on debit or prepaid cards, require notice about 30 days ahead, and some states restrict them.
          </li>
          <li>Reload this page: every row should be green.</li>
        </ol>
      </section>

      {!live && (
        <section className="card space-y-2 text-sm">
          <h2 className="text-lg font-semibold">Sandbox test details</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Visa <span className="font-mono">4111 1111 1111 1111</span> or <span className="font-mono">4007 0000 0002 7</span>, any future expiry, any CVV.</li>
            <li>Mastercard <span className="font-mono">5424 0000 0000 0015</span> · Amex <span className="font-mono">3700 0000 0000 002</span> · Discover <span className="font-mono">6011 0000 0000 0012</span></li>
            <li>Billing ZIP <span className="font-mono">46282</span> forces a decline, to test the error message.</li>
            <li>eCheck: routing <span className="font-mono">121042882</span>, any account number of 4–17 digits.</li>
          </ul>
        </section>
      )}
    </div>
  );
}

function CheckRow({ c }: { c: Check }) {
  return (
    <div className="flex items-start gap-3 px-5 py-3 text-sm">
      <span
        className={`mt-0.5 h-5 w-5 shrink-0 ${c.ok === true ? "icon-[lucide--circle-check] text-green-600" : c.ok === false ? "icon-[lucide--circle-x] text-red-600" : "icon-[lucide--circle-minus] text-muted"}`}
        aria-label={c.ok === true ? "OK" : c.ok === false ? "Problem" : "Not applicable"}
      />
      <div>
        <p className="font-medium">{c.label}</p>
        {c.detail && <p className="text-muted">{c.detail}</p>}
      </div>
    </div>
  );
}
