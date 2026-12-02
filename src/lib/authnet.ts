import "server-only";
import { STORES, storeName } from "@/lib/woo/stores";

/**
 * Authorize.net JSON API client.
 *
 * Each brand has its OWN Authorize.net account, so its share of an order goes straight to
 * that company. A brand takes card/ACH once all three of its keys are set:
 *   AUTHNET_<PREFIX>_API_LOGIN_ID, AUTHNET_<PREFIX>_TRANSACTION_KEY, AUTHNET_<PREFIX>_CLIENT_KEY
 * where <PREFIX> is the store's envPrefix (src/lib/woo/stores.ts), e.g. UNKNOWN_SUPPRESSORS.
 * Brands without keys take checks and net terms only. AUTHNET_ENV (sandbox/production) is shared.
 *
 * The old single shared account (NEXT_PUBLIC_AUTHNET_*) is only used for payments made
 * through it before brands had their own (payments.merchant = null): voids and status checks.
 * Note: Authorize.net is strict about the ORDER of keys in transactionRequest, so
 * objects below are built in the documented order (transactionType, amount, payment,
 * refTransId, order, customer, billTo).
 */

const ENDPOINT =
  process.env.AUTHNET_ENV === "production"
    ? "https://api.authorize.net/xml/v1/request.api"
    : "https://apitest.authorize.net/xml/v1/request.api";

/** One Authorize.net account. `key` is the store key, or null for the old shared account. */
export type Merchant = { key: string | null; name: string; apiLoginId: string; transactionKey: string; clientKey: string };

const env = (name: string) => process.env[name]?.trim() ?? "";

/** The env var names for a store's account (shown on Admin → Payments). */
export function merchantEnvNames(storeKey: string) {
  const prefix = STORES.find((s) => s.key === storeKey)?.envPrefix ?? storeKey.toUpperCase().replace(/-/g, "_");
  return { apiLoginId: `AUTHNET_${prefix}_API_LOGIN_ID`, transactionKey: `AUTHNET_${prefix}_TRANSACTION_KEY`, clientKey: `AUTHNET_${prefix}_CLIENT_KEY` };
}

/** A store's account as configured, ready or not. */
function storeMerchant(storeKey: string): Merchant {
  const n = merchantEnvNames(storeKey);
  return { key: storeKey, name: storeName(storeKey), apiLoginId: env(n.apiLoginId), transactionKey: env(n.transactionKey), clientKey: env(n.clientKey) };
}

const legacyMerchant = (): Merchant => ({
  key: null,
  name: "Shared account (before per-brand accounts)",
  apiLoginId: env("NEXT_PUBLIC_AUTHNET_API_LOGIN_ID"),
  transactionKey: env("AUTHNET_TRANSACTION_KEY"),
  clientKey: env("NEXT_PUBLIC_AUTHNET_CLIENT_KEY"),
});

const isReady = (m: Merchant) => Boolean(m.apiLoginId && m.transactionKey && m.clientKey);

/** The brand's own account if it takes card/ACH, else null (checks and terms only). */
export function merchantForStore(storeKey: string): Merchant | null {
  const m = storeMerchant(storeKey);
  return isReady(m) ? m : null;
}

/** The account a recorded payment went through (payments.merchant). */
export function merchantByKey(key: string | null): Merchant {
  return key === null ? legacyMerchant() : storeMerchant(key);
}

/** Store keys that take card/ACH online right now. */
export function onlineStores(): string[] {
  return STORES.filter((s) => merchantForStore(s.key)).map((s) => s.key);
}

async function call<T>(m: Merchant, root: string, payload: Record<string, unknown>): Promise<T> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ [root]: { merchantAuthentication: { name: m.apiLoginId, transactionKey: m.transactionKey }, ...payload } }),
    cache: "no-store",
  });
  // The API prefixes its JSON with a byte-order mark.
  const text = (await res.text()).replace(/^﻿/, "");
  return JSON.parse(text) as T;
}

/** Token from Accept.js in the browser: card or bank details never reach our server. */
export type OpaqueData = { dataDescriptor: string; dataValue: string };

export type TxResult = {
  ok: boolean;
  transId?: string;
  last4?: string;
  /** Authorize.net held it for review (responseCode 4). */
  heldForReview?: boolean;
  error?: string;
};

type CreateTxResponse = {
  transactionResponse?: {
    responseCode?: string;
    transId?: string;
    accountNumber?: string;
    errors?: { errorCode: string; errorText: string }[];
    messages?: { code: string; description: string }[];
  };
  messages: { resultCode: "Ok" | "Error"; message: { code: string; text: string }[] };
};

async function createTransaction(m: Merchant, transactionRequest: Record<string, unknown>, refId?: string): Promise<TxResult> {
  if (!m.apiLoginId || !m.transactionKey) return { ok: false, error: `${m.name} isn't set up for online payments.` };
  try {
    const r = await call<CreateTxResponse>(m, "createTransactionRequest", {
      ...(refId ? { refId: refId.slice(0, 20) } : {}),
      transactionRequest,
    });
    const tr = r.transactionResponse;
    const code = tr?.responseCode;
    if (r.messages.resultCode === "Ok" && (code === "1" || code === "4")) {
      return {
        ok: true,
        transId: tr?.transId,
        last4: tr?.accountNumber?.replace(/\D/g, "").slice(-4),
        heldForReview: code === "4",
      };
    }
    const error = tr?.errors?.[0]?.errorText ?? r.messages.message?.[0]?.text ?? "Payment was declined";
    return { ok: false, transId: tr?.transId, error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Payment service unavailable" };
  }
}

type TxContext = {
  invoiceNumber: string;
  description: string;
  email: string;
  /** Name on the card and the card's address (for the address check, AVS). */
  billTo?: TxAddress | null;
  /** Where the order ships (checkout) or the dealer's shipping address on file (invoices). */
  shipTo?: TxAddress | null;
};
type TxAddress = { firstName: string; lastName: string; company?: string; address1: string; address2?: string; city: string; state: string; postcode: string; phone?: string };

function txAddress(a: TxAddress, phone: boolean) {
  return {
    firstName: a.firstName.slice(0, 50),
    lastName: a.lastName.slice(0, 50),
    ...(a.company ? { company: a.company.slice(0, 50) } : {}),
    address: [a.address1, a.address2].filter(Boolean).join(", ").slice(0, 60),
    city: a.city.slice(0, 40),
    state: a.state.slice(0, 40),
    zip: a.postcode.slice(0, 20),
    country: "US",
    ...(phone && a.phone ? { phoneNumber: a.phone.slice(0, 25) } : {}),
  };
}

/**
 * Authorize.net's billTo and shipTo, trimmed to its field lengths. Key order matters to
 * Authorize.net: these come after "customer", billTo before shipTo (shipTo has no phone).
 */
function billTo(ctx: TxContext) {
  return {
    ...(ctx.billTo ? { billTo: txAddress(ctx.billTo, true) } : {}),
    ...(ctx.shipTo ? { shipTo: txAddress(ctx.shipTo, false) } : {}),
  };
}

function money(n: number) {
  return n.toFixed(2);
}

/** Card: authorize now, capture later (used so a split payment can be rolled back). */
export function authorizeCard(m: Merchant, amount: number, token: OpaqueData, ctx: TxContext, refId?: string) {
  return createTransaction(
    m,
    {
      transactionType: "authOnlyTransaction",
      amount: money(amount),
      payment: { opaqueData: token },
      order: { invoiceNumber: ctx.invoiceNumber.slice(0, 20), description: ctx.description.slice(0, 255) },
      customer: { email: ctx.email },
      ...billTo(ctx),
    },
    refId,
  );
}

/** eCheck (ACH) debit. There is no authorize-only step for eCheck. */
export function debitBank(m: Merchant, amount: number, token: OpaqueData, ctx: TxContext, refId?: string) {
  return createTransaction(
    m,
    {
      transactionType: "authCaptureTransaction",
      amount: money(amount),
      payment: { opaqueData: token },
      order: { invoiceNumber: ctx.invoiceNumber.slice(0, 20), description: ctx.description.slice(0, 255) },
      customer: { email: ctx.email },
      ...billTo(ctx),
    },
    refId,
  );
}

/** Card: authorize and capture in one step (invoice payments, where nothing needs rolling back). */
export function chargeCard(m: Merchant, amount: number, token: OpaqueData, ctx: TxContext, refId?: string) {
  return createTransaction(
    m,
    {
      transactionType: "authCaptureTransaction",
      amount: money(amount),
      payment: { opaqueData: token },
      order: { invoiceNumber: ctx.invoiceNumber.slice(0, 20), description: ctx.description.slice(0, 255) },
      customer: { email: ctx.email },
      ...billTo(ctx),
    },
    refId,
  );
}

export function captureAuthorized(m: Merchant, transId: string, amount: number) {
  return createTransaction(m, { transactionType: "priorAuthCaptureTransaction", amount: money(amount), refTransId: transId });
}

export function voidTransaction(m: Merchant, transId: string) {
  return createTransaction(m, { transactionType: "voidTransaction", refTransId: transId });
}

/** e.g. capturedPendingSettlement, settledSuccessfully, returnedItem, voided, declined, FDSPendingReview */
export async function getTransactionStatus(m: Merchant, transId: string): Promise<string | null> {
  try {
    const r = await call<{ transaction?: { transactionStatus?: string } }>(m, "getTransactionDetailsRequest", { transId });
    return r.transaction?.transactionStatus ?? null;
  } catch {
    return null;
  }
}

/** Public keys for Accept.js, per store. A token only works with the account it was made for. */
export type AcceptJsConfig = { url: string; merchants: Record<string, { apiLoginId: string; clientKey: string }> };

/**
 * What the browser needs to load Accept.js and turn card/bank details into a token for each
 * brand that takes online payment. The API Login ID and Public Client Key are public by design.
 */
export function acceptJsConfig(): AcceptJsConfig {
  const merchants: AcceptJsConfig["merchants"] = {};
  for (const key of onlineStores()) {
    const m = merchantForStore(key)!;
    merchants[key] = { apiLoginId: m.apiLoginId, clientKey: m.clientKey };
  }
  return {
    url: process.env.AUTHNET_ENV === "production" ? "https://js.authorize.net/v1/Accept.js" : "https://jstest.authorize.net/v1/Accept.js",
    merchants,
  };
}

// --- Setup / health check (Admin → Payments) ---

export type AuthnetEnv = "production" | "sandbox";
export const authnetEnv = (): AuthnetEnv => (process.env.AUTHNET_ENV === "production" ? "production" : "sandbox");

/** Which of an account's settings are present (values are never returned). */
export function merchantSetup(storeKey: string | null) {
  const m = merchantByKey(storeKey);
  return { merchant: m, apiLoginId: Boolean(m.apiLoginId), transactionKey: Boolean(m.transactionKey), clientKey: Boolean(m.clientKey), ready: isReady(m) };
}

export type MerchantCheck =
  | {
      ok: true;
      merchantName?: string;
      gatewayId?: string;
      isTestMode: boolean;
      paymentMethods: string[];
      acceptsCards: boolean;
      acceptsEcheck: boolean;
      /** Whether the configured Public Client Key matches the account's. */
      clientKeyMatches: boolean | null;
    }
  | { ok: false; error: string; code?: string };

/** Ask Authorize.net who these credentials belong to and what the account accepts. */
export async function checkMerchant(m: Merchant): Promise<MerchantCheck> {
  type Resp = {
    isTestMode?: boolean;
    merchantName?: string;
    gatewayId?: string;
    paymentMethods?: string[];
    publicClientKey?: string;
    messages: { resultCode: "Ok" | "Error"; message: { code: string; text: string }[] };
  };
  try {
    const r = await call<Resp>(m, "getMerchantDetailsRequest", {});
    if (r.messages.resultCode !== "Ok") {
      const m = r.messages.message?.[0];
      return { ok: false, code: m?.code, error: m?.text ?? "Authorize.net rejected the request." };
    }
    const methods = r.paymentMethods ?? [];
    const configured = m.clientKey;
    return {
      ok: true,
      merchantName: r.merchantName,
      gatewayId: r.gatewayId,
      isTestMode: Boolean(r.isTestMode),
      paymentMethods: methods,
      acceptsCards: methods.some((m) => /visa|master|amex|american|discover|jcb|diners/i.test(m)),
      acceptsEcheck: methods.some((m) => /echeck/i.test(m)),
      clientKeyMatches: configured && r.publicClientKey ? configured === r.publicClientKey : null,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't reach Authorize.net." };
  }
}
