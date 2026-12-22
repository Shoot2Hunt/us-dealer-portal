const ORDER: Record<string, [string, string]> = {
  pending_approval: ["Pending approval", "bg-sky-50 text-sky-800"],
  processing: ["Processing", "bg-green-50 text-green-800"],
  awaiting_payment: ["Waiting for payment", "bg-amber-50 text-amber-800"],
  payment_problem: ["Payment problem", "bg-red-50 text-red-700"],
  failed: ["Failed", "bg-red-50 text-red-700"],
  cancelled: ["Cancelled", "bg-panel text-muted"],
};

const PAYMENT: Record<string, string> = {
  authorized: "Authorized",
  captured: "Paid",
  pending_settlement: "Clearing",
  settled: "Paid",
  awaiting_check: "Waiting for check",
  received: "Check received",
  declined: "Declined",
  voided: "Voided",
  returned: "Returned",
  invoiced: "Invoiced, not yet paid",
  superseded: "Paid another way",
  adjustment: "Balance adjusted",
};

/** Woo statuses meaning a brand's part won't ship (cancelled, refunded, failed, trashed). */
const WOO_DROPPED = new Set(["cancelled", "refunded", "failed", "trash"]);

/**
 * A processing order's progress from the brands' WooCommerce statuses: "Shipped" once every
 * brand still in the order has marked theirs Completed, "Partly shipped" when some have.
 * Null otherwise (the portal status says it all).
 */
export function fulfilmentStatus(status: string, wooStatuses: (string | null)[] | undefined): [string, string] | null {
  if (status !== "processing" || !wooStatuses?.length) return null;
  const live = wooStatuses.filter((s) => !WOO_DROPPED.has(s ?? ""));
  const shipped = live.filter((s) => s === "completed").length;
  if (!shipped) return null;
  return shipped === live.length ? ["Shipped", "bg-emerald-100 text-emerald-800"] : ["Partly shipped", "bg-teal-50 text-teal-800"];
}

/** `woo`: each brand's WooCommerce status, so a shipped order shows as Shipped. */
export function OrderStatus({ status, woo }: { status: string; woo?: (string | null)[] }) {
  const [label, cls] = fulfilmentStatus(status, woo) ?? ORDER[status] ?? [status, "bg-panel text-muted"];
  return <span className={`badge ${cls}`}>{label}</span>;
}

export const orderStatusLabel = (s: string) => ORDER[s]?.[0] ?? s;
export const paymentLabel = (s: string) => PAYMENT[s] ?? s;
export const methodLabel = (m: string) => (m === "ach" ? "ACH" : m === "card" ? "Card" : m === "terms" ? "Net terms" : "Check");
