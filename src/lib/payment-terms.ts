/**
 * Payment terms wording and rules shared by signup, Billing, checkout and admin pages.
 * Safe to import from client components (no server-only code).
 *
 * Every dealer agrees at signup to have their payment method on file auto-debited:
 *   - Not on net terms: on the ship date of each shipment.
 *   - On net terms (e.g. Net 30): 2 days after the terms run out, so 32 days after the ship
 *     date of each shipment for Net 30.
 * An order sent in several shipments is debited per shipment, for that shipment only.
 */

/** The terms dealers can ask for at signup. Admins approve them in Admin → Dealers. */
export const NET30_DAYS = 30;

/** Days after the ship date that a dealer on `termsDays` net terms is auto-debited (32 for Net 30). */
export const debitDaysAfterShip = (termsDays: number) => termsDays + 2;

/** Label for net terms in payment dropdowns, e.g. "Net 30". */
export const termsLabel = (termsDays: number) => `Net ${termsDays}`;

/**
 * The Net 30 Dealer Credit Terms Agreement, signed at signup when asking for Net 30, or at
 * checkout the first time a dealer on net terms picks them without having signed this version.
 * The PDF lives at public/agreements/net-30-agreement.pdf (not under /legal, which is a page
 * route). When its wording changes, replace the PDF and bump the version: each signature
 * records what was signed, and dealers on terms are asked to sign the new version at checkout.
 */
export const NET30_AGREEMENT_PATH = "/agreements/net-30-agreement.pdf";
export const NET30_AGREEMENT_READY = true;
export const NET30_AGREEMENT_VERSION = "2026-12";

/** True when the dealer has signed the current Net 30 agreement. */
export const hasSignedNet30 = (u: { net30SignedName: string | null; net30AgreementVersion: string | null }) =>
  Boolean(u.net30SignedName) && u.net30AgreementVersion === NET30_AGREEMENT_VERSION;

/** The signer's typed name and title, tidied and checked. Same rules at signup and checkout. */
export function parseNet30Signature(name: unknown, title: unknown): { name: string; title: string } | { error: string } {
  const tidy = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ");
  const n = tidy(name);
  const t = tidy(title);
  if (n.length < 2 || n.length > 100) return { error: "Sign the Net 30 agreement by typing your full name." };
  if (t.length < 2 || t.length > 80) return { error: "Enter your title (e.g. Owner) to sign the Net 30 agreement." };
  return { name: n, title: t };
}

/** The payment methods a dealer can choose to keep on file for auto-debit. */
export const AUTO_DEBIT_METHODS = { card: "Credit card", ach: "ACH (bank account)" } as const;
export type AutoDebitMethod = keyof typeof AUTO_DEBIT_METHODS;
export const isAutoDebitMethod = (v: unknown): v is AutoDebitMethod => v === "card" || v === "ach";

/** What a Net 30 dealer agrees to (signup form, checkout and emails). */
export const NET30_DEBIT_TERMS = `Your payment method on file is auto-debited ${debitDaysAfterShip(NET30_DAYS)} days after the ship date of each shipment. When an order ships in more than one shipment, each shipment is debited on its own, ${debitDaysAfterShip(NET30_DAYS)} days after it ships, for that shipment's items only, not the full order total.`;

/** What a dealer not on net terms agrees to. */
export const SHIP_DATE_DEBIT_TERMS =
  "Your payment method on file is auto-debited on the ship date of each shipment. When an order ships in more than one shipment, each shipment is debited on its own ship date, for that shipment's items only.";

/** The checkout pop-up shown when a dealer ticks "Allow multiple shipments". Wording approved by the business. */
export const MULTI_SHIPMENT_NOTICE =
  "You are agreeing to multiple shipments for this order. If you are on Net 30 payment terms, your account will be auto-debited 32 days from the ship date PER SHIPMENT, or if you are not on Net 30 payment terms, you agree to have your account auto-debited on the ship date PER SHIPMENT.";

export const MULTI_SHIPMENT_LABEL = "Allow multiple shipments (leave unchecked to ship in full once all suppressors are ready).";
