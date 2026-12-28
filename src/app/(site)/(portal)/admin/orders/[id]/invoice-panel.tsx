import type { getOrderForUser } from "@/lib/orders";
import { balanceOf, formatDue, getInvoices, todayIso } from "@/lib/invoices";
import { autoDebitInfo, AUTO_DEBIT_MAX_ATTEMPTS } from "@/lib/auto-debit";
import { storeName } from "@/lib/woo/stores";
import { usd } from "@/lib/money";
import { ConfirmButton } from "@/components/confirm-button";
import { chargeInvoiceNow, updateInvoice } from "../../actions";

type Detail = NonNullable<Awaited<ReturnType<typeof getOrderForUser>>>;

/**
 * Admin order page → Billing (super admins): set what the order still owes and when it's due,
 * skip auto-debit for it, or charge the dealer's saved payment method now.
 */
export async function InvoicePanel({ detail }: { detail: Detail }) {
  const { order, payments, storeOrders } = detail;
  const perStore = payments.length > 0 && payments.every((p) => p.store);
  // What each brand is still owed (orders from before per-brand payments: one amount for the order).
  const rows = perStore || !payments.length
    ? storeOrders.map((so) => ({ key: so.store, name: storeName(so.store), owed: balanceOf({ total: so.subtotal }, payments.filter((p) => p.store === so.store)).balance }))
    : [{ key: "order", name: "Order", owed: balanceOf(order, payments).balance }];
  const owed = rows.reduce((s, r) => s + r.owed, 0);
  const { invoices } = await getInvoices(order.userId);
  const info = await autoDebitInfo(order, invoices.find((i) => i.orderId === order.id) ?? null);
  const past = Boolean(order.dueDate && owed > 0 && order.dueDate < todayIso());

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <span className="icon-[lucide--receipt-text] h-5 w-5 text-accent" aria-hidden="true" /> Billing
        </h2>
        <span className={`badge ${owed <= 0 ? "bg-green-50 text-green-800" : past ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
          {owed <= 0 ? "Nothing owed" : `${usd(owed / 100)} owed${order.dueDate ? `, ${past ? "was due" : "due"} ${formatDue(order.dueDate)}` : ", due on receipt"}`}
        </span>
      </div>

      <form action={updateInvoice} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="orderId" value={order.id} />
        {rows.map((r) => (
          <label key={r.key} className="block text-sm">
            <span className="label">Amount owed{rows.length > 1 ? ` (${r.name})` : ""}</span>
            <span className="relative block w-36">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">$</span>
              <input className="input pl-6 text-right" name={`owed:${r.key}`} inputMode="decimal" defaultValue={(r.owed / 100).toFixed(2)} required />
            </span>
          </label>
        ))}
        <label className="block text-sm">
          <span className="label">Due date</span>
          <input className="input w-44" type="date" name="dueDate" defaultValue={order.dueDate ?? ""} />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="autoDebitPaused" defaultChecked={order.autoDebitPaused} /> Don&apos;t auto-debit this order
        </label>
        <button className="btn-accent">Save</button>
      </form>
      <p className="text-xs text-muted">
        Changing the amount doesn&apos;t change the order&apos;s items or total: it&apos;s recorded as a balance adjustment. Leave the due date empty for due on receipt.
      </p>

      <div className="flex flex-wrap items-start justify-between gap-3 border-t border-line pt-4 text-sm">
        <AutoDebitStatus info={info} owed={owed} />
        {owed > 0 && info.savedLabel && (
          <form action={chargeInvoiceNow}>
            <input type="hidden" name="orderId" value={order.id} />
            <ConfirmButton
              className="btn-ghost inline-flex items-center gap-1.5"
              confirm={{
                title: `Charge ${usd(owed / 100)} now?`,
                body: `It's charged to the dealer's ${info.savedLabel}, plus any card fee, and they're emailed a receipt.`,
                confirmLabel: "Charge now",
                icon: "icon-[lucide--credit-card]",
              }}
            >
              <span className="icon-[lucide--zap] h-4 w-4" aria-hidden="true" /> Charge now
            </ConfirmButton>
          </form>
        )}
      </div>
    </section>
  );
}

function AutoDebitStatus({ info, owed }: { info: Awaited<ReturnType<typeof autoDebitInfo>>; owed: number }) {
  const line = (icon: string, text: React.ReactNode, tone = "text-muted") => (
    <p className={`flex items-start gap-2 ${tone}`}>
      <span className={`${icon} mt-0.5 h-4 w-4 shrink-0`} aria-hidden="true" /> <span>{text}</span>
    </p>
  );
  return (
    <div className="space-y-1.5">
      <p className="font-medium">Auto-debit</p>
      {line("icon-[lucide--wallet-cards]", info.savedLabel ? <>On file: <strong className="text-fg">{info.savedLabel}</strong></> : "The dealer hasn't saved a payment method (Billing page).")}
      {owed <= 0
        ? null
        : !info.terms
          ? line("icon-[lucide--info]", "Not a net-terms order, so it isn't auto-debited on a schedule. Use Charge now to collect it.")
          : !info.enabled
            ? line("icon-[lucide--power-off]", "Auto-debit is off in Settings → Payment options.", "text-amber-700")
            : info.paused
              ? line("icon-[lucide--pause]", "Skipped for this order.", "text-amber-700")
              : info.gaveUp
                ? line("icon-[lucide--octagon-x]", `Stopped after ${AUTO_DEBIT_MAX_ATTEMPTS} failed tries. Change the amount or due date to start again.`, "text-red-600")
                : info.debitOn
                  ? line("icon-[lucide--calendar-clock]", <>Charged on <strong className="text-fg">{formatDue(info.debitOn)}</strong>{info.debitOn <= todayIso() ? " (the next morning run)" : ""}.</>)
                  : line("icon-[lucide--calendar-x]", "No due date, so it isn't auto-debited. Set one above.", "text-amber-700")}
      {owed > 0 && info.blocked.length > 0 && line("icon-[lucide--triangle-alert]", `Can't be auto-debited: ${info.blocked.join("; ")}.`, "text-amber-700")}
      {info.lastError &&
        line(
          "icon-[lucide--circle-x]",
          <>Last try{info.lastAttemptAt ? ` (${info.lastAttemptAt.toLocaleString()})` : ""} failed: {info.lastError}{info.attempts ? ` · try ${info.attempts} of ${AUTO_DEBIT_MAX_ATTEMPTS}` : ""}</>,
          "text-red-600",
        )}
    </div>
  );
}
