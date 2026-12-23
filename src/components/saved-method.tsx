"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { loadAcceptJs, tokenize, type BankInput } from "@/lib/accept";
import { CardFields, cardholderOf, emptyCardForm } from "@/components/card-fields";
import { useConfirm } from "@/components/confirm-dialog";
import type { Address } from "@/lib/db/schema";
import type { AcceptJsConfig } from "@/lib/authnet";
import { feeLabel } from "@/lib/card-fee";

type Method = "card" | "ach";
const emptyBank: BankInput = { routingNumber: "", accountNumber: "", nameOnAccount: "", accountType: "businessChecking" };

/**
 * The card or bank account kept on file for auto-debit. Details go straight to Authorize.net
 * (one token per brand account); the portal only keeps what to show, e.g. "Visa ending 1111".
 */
export function SavedMethod({
  saved,
  methods,
  acceptJs,
  cardFeePercent,
  shippingAddress,
  billingAddress,
  autoDebit,
}: {
  saved: string | null;
  methods: readonly Method[];
  acceptJs: AcceptJsConfig;
  cardFeePercent: number;
  shippingAddress: Address | null;
  billingAddress: Address | null;
  /** Net terms days, and how many days after the due date invoices are debited. Null = not on terms. */
  autoDebit: { termsDays: number; daysAfterDue: number; on: boolean } | null;
}) {
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirm();
  const [open, setOpen] = useState(!saved);
  const [method, setMethod] = useState<Method>(methods[0] ?? "card");
  const nameFrom = billingAddress ?? shippingAddress;
  const emptyCard = { ...emptyCardForm(nameFrom ? `${nameFrom.firstName} ${nameFrom.lastName}`.trim() : "", billingAddress), same: Boolean(shippingAddress) && !billingAddress };
  const [card, setCard] = useState(emptyCard);
  const [bank, setBank] = useState(emptyBank);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const brands = Object.keys(acceptJs.merchants);

  useEffect(() => {
    if (open && methods.length) loadAcceptJs(acceptJs.url).catch(() => {});
  }, [open, methods.length, acceptJs.url]);

  const when = autoDebit
    ? `${autoDebit.termsDays + autoDebit.daysAfterDue} days after each invoice starts (${autoDebit.daysAfterDue ? `${autoDebit.daysAfterDue} day${autoDebit.daysAfterDue === 1 ? "" : "s"} after its due date` : "on its due date"})`
    : "for invoices as set out in your payment terms";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    if (!agree) return setError("Tick the box to authorize auto-debit.");
    setBusy(true);
    try {
      await loadAcceptJs(acceptJs.url);
      const forCard = method === "card" ? cardholderOf(card, shippingAddress) : null;
      // A saved method only works in the brand account it was saved in, so it's tokenized for each.
      const tokens: Record<string, { dataDescriptor: string; dataValue: string }> = {};
      for (const store of brands) tokens[store] = await tokenize(acceptJs.merchants[store], forCard ? { card: forCard.card } : { bank });
      const res = await fetch("/api/billing/payment-method", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method,
          tokens,
          cardholder: forCard?.holder,
          expires: method === "card" && card.month && card.year ? `${card.month.padStart(2, "0")}/${card.year.slice(-2)}` : undefined,
          agree: true,
        }),
      });
      const r = await res.json();
      if (!r.ok) throw new Error(r.error ?? "Your payment method wasn't saved.");
      setDone(`Saved: ${r.label}.`);
      setCard(emptyCard);
      setBank(emptyBank);
      setAgree(false);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your payment method wasn't saved.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: "Remove your payment method on file?",
      body: autoDebit ? "Invoices won't be auto-debited until you save another. You'll need to pay them on the Billing page before they're past due." : undefined,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const r = await (await fetch("/api/billing/payment-method", { method: "DELETE" })).json();
      setDone(r.ok ? "Your payment method was removed." : "Removed here, but Authorize.net didn't confirm it. We've been told.");
      setOpen(true);
      router.refresh();
    } catch {
      setError("Couldn't remove it. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-4">
      {confirmDialog}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <span className="icon-[lucide--repeat] h-5 w-5 text-accent" aria-hidden="true" /> Payment method on file
          </h2>
          <p className="mt-1 text-sm text-muted">
            {autoDebit
              ? autoDebit.on
                ? `Your Net ${autoDebit.termsDays} invoices are auto-debited to this ${when}, unless you pay them first.`
                : `Used to auto-debit your Net ${autoDebit.termsDays} invoices ${when}.`
              : "Kept on file for auto-debit, as you agreed when you signed up."}
          </p>
        </div>
      </div>

      {/* What's on file, big and clear under the heading, with its buttons beside it. */}
      {saved && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel px-4 py-3">
          <p className="flex items-center gap-3">
            <span
              className={`${/bank|checking|savings|ach/i.test(saved) ? "icon-[lucide--landmark]" : "icon-[lucide--credit-card]"} h-7 w-7 shrink-0 text-accent`}
              aria-hidden="true"
            />
            <span>
              <span className="block text-lg font-semibold leading-tight">{saved}</span>
            </span>
          </p>
          <div className="flex items-center gap-2">
            {!open && (
              <button type="button" className="btn-ghost text-sm" onClick={() => setOpen(true)} disabled={busy}>
                Replace
              </button>
            )}
            <button type="button" className="btn-ghost text-sm text-red-600" onClick={remove} disabled={busy}>
              Remove
            </button>
          </div>
        </div>
      )}

      {done && <p role="status" className="animate-fade-up rounded bg-green-50 p-2 text-sm text-green-900">{done}</p>}

      {open &&
        (methods.length === 0 || brands.length === 0 ? (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Saving a payment method isn&apos;t available right now. Please contact us.</p>
        ) : (
          <form onSubmit={save} className="max-w-md space-y-4">
            {methods.length > 1 && (
              <div className="flex rounded-md border border-line p-0.5 text-sm">
                {methods.map((m) => (
                  <button
                    type="button"
                    key={m}
                    onClick={() => setMethod(m)}
                    className={`flex-1 rounded px-3 py-1.5 transition-colors ${method === m ? "bg-ink text-white" : "text-muted hover:text-fg"}`}
                  >
                    {m === "card" ? "Card" : "Bank (ACH)"}
                  </button>
                ))}
              </div>
            )}
            {method === "card" ? (
              <CardFields idPrefix="saved-card" value={card} onChange={setCard} sameAs={shippingAddress} />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <input className="input col-span-2" placeholder="Name on account *" value={bank.nameOnAccount} onChange={(e) => setBank({ ...bank, nameOnAccount: e.target.value })} required />
                <input className="input" placeholder="Routing number *" inputMode="numeric" value={bank.routingNumber} onChange={(e) => setBank({ ...bank, routingNumber: e.target.value })} required />
                <input className="input" placeholder="Account number *" inputMode="numeric" value={bank.accountNumber} onChange={(e) => setBank({ ...bank, accountNumber: e.target.value })} required />
                <select className="input col-span-2" value={bank.accountType} onChange={(e) => setBank({ ...bank, accountType: e.target.value as BankInput["accountType"] })}>
                  <option value="businessChecking">Business checking</option>
                  <option value="checking">Checking</option>
                  <option value="savings">Savings</option>
                </select>
              </div>
            )}
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>
                I authorize {brands.length > 1 ? "each brand I order from" : "you"} to charge this {method === "card" ? "card" : "bank account"} for my unpaid invoices {when}, for the amount then owed
                {method === "card" && cardFeePercent > 0 ? `, plus the ${feeLabel(cardFeePercent)} card fee` : ""}. I can remove it here, or pay invoices myself on the Billing page, at any time.
              </span>
            </label>
            {error && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button className="btn-accent" disabled={busy}>
                {busy ? (
                  <>
                    <span className="icon-[lucide--loader-circle] h-4 w-4 animate-spin" aria-hidden="true" /> Saving…
                  </>
                ) : saved ? (
                  "Replace payment method"
                ) : (
                  "Save payment method"
                )}
              </button>
              {saved && (
                <button type="button" className="btn-ghost" onClick={() => setOpen(false)} disabled={busy}>
                  Cancel
                </button>
              )}
            </div>
            <p className="text-xs text-muted">
              {method === "card" ? "We check the card with your bank (no charge). " : ""}Card and bank details go straight to Authorize.net and are never stored by the portal.
            </p>
          </form>
        ))}
    </section>
  );
}
