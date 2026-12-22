import type { Order, Payment } from "@/lib/db/schema";

/*
 * Invoice money and date math with no server imports, so it can be unit-tested
 * (tests/billing) and shared. src/lib/invoices.ts re-exports all of it.
 */

/** Rows that record money still owed, not money received. */
export const PLACEHOLDER_STATUSES = ["awaiting_check", "invoiced"] as const;
export const PAID_STATUSES = new Set(["captured", "settled", "received"]);
/** Taken but not final yet: counted as paid toward the balance, shown as "clearing". */
export const CLEARING_STATUSES = new Set(["authorized", "pending_settlement"]);

/** Due dates and "past due" are counted in the business's own time zone. */
export const BUSINESS_TZ = "America/Denver";

export const cents = (n: number | string) => Math.round(Number(n) * 100);
export const dollars = (c: number) => (c / 100).toFixed(2);

/** Today as yyyy-mm-dd in the business time zone. */
export function todayIso(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const daysBetween = (fromIso: string, toIso: string) => Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 864e5);

/** e.g. "Dec 24, 2026" */
export const formatDue = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * What an order has been paid, what's still clearing, and what's left to pay (all in cents).
 * `adjusted`: what admins took off the balance by setting the amount owed (negative = added).
 */
export function balanceOf(order: Pick<Order, "total">, ps: Pick<Payment, "status" | "amount">[]) {
  let paid = 0;
  let clearing = 0;
  let adjusted = 0;
  for (const p of ps) {
    if (PAID_STATUSES.has(p.status)) paid += cents(p.amount);
    else if (CLEARING_STATUSES.has(p.status)) clearing += cents(p.amount);
    else if (p.status === "adjustment") adjusted += cents(p.amount);
  }
  const invoiced = ps.filter((p) => p.status === "invoiced").reduce((s, p) => s + cents(p.amount), 0);
  return { paid, clearing, adjusted, balance: Math.max(0, cents(order.total) - paid - clearing - adjusted), invoiced };
}

/** The day an invoice due on `dueDate` is auto-debited (src/lib/auto-debit.ts). */
export const autoDebitDate = (dueDate: string, settings: { autoDebitDaysAfterDue: number }) => addDays(dueDate, settings.autoDebitDaysAfterDue);
