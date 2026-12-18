"use client";

import { useFormStatus } from "react-dom";
import { approveOrderAction, rejectOrderAction } from "./actions";

function Submit({ className, children, busy }: { className: string; children: React.ReactNode; busy: string }) {
  const { pending } = useFormStatus();
  return (
    <button className={className} disabled={pending}>
      {pending ? busy : children}
    </button>
  );
}

/**
 * Approve and Reject for one pending order. Used on the approvals list (`from="list"`) and the
 * admin order page. Approving charges the card, so it asks first.
 */
export function ApprovalButtons({ orderId, number, charge, from, newDealer = false }: { orderId: string; number: number; charge: string | null; from: "list" | "order"; newDealer?: boolean }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <form
        action={approveOrderAction}
        onSubmit={(e) => {
          if (!window.confirm(`Approve order #${number}?${newDealer ? "\n\nThis also approves the dealer's account and marks their SOT verified." : ""}${charge ? `\n\n${charge} will be charged to the dealer's card.` : ""}\n\nPaid brands are released to ship.`)) e.preventDefault();
        }}
      >
        <input type="hidden" name="orderId" value={orderId} />
        <input type="hidden" name="from" value={from} />
        <Submit className="btn-accent inline-flex items-center gap-1.5" busy="Approving…">
          <span className="icon-[lucide--check] h-4 w-4" aria-hidden="true" /> {newDealer ? "Approve dealer and order" : "Approve"}
        </Submit>
      </form>
      <details className="rounded-md border border-red-200 bg-surface text-sm">
        <summary className="cursor-pointer list-none px-3 py-2 font-medium text-red-700 hover:bg-red-50">
          <span className="icon-[lucide--x] mr-1 inline-block h-4 w-4 align-[-3px]" aria-hidden="true" /> Reject
        </summary>
        <form action={rejectOrderAction} className="w-72 space-y-2 border-t border-red-100 p-3">
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="from" value={from} />
          <label className="label" htmlFor={`reason-${orderId}`}>Reason (emailed to the dealer)</label>
          <textarea id={`reason-${orderId}`} name="reason" rows={3} maxLength={500} className="input" placeholder="Optional" />
          <p className="text-xs text-muted">Voids the card authorization and any bank payment, and cancels the WooCommerce orders (stock goes back).</p>
          <Submit className="btn w-full justify-center bg-red-600 text-white hover:bg-red-700" busy="Rejecting…">
            Reject order #{number}
          </Submit>
        </form>
      </details>
    </div>
  );
}
