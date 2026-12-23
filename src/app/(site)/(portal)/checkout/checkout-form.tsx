"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Address } from "@/lib/db/schema";
import type { PaymentSettings } from "@/lib/portal-data";
import type { AcceptJsConfig } from "@/lib/authnet";
import { useCart } from "@/components/cart";
import { usd } from "@/lib/money";
import { cardFeeCents, feeLabel } from "@/lib/card-fee";
import { PhoneInput } from "@/components/phone-input";
import { loadAcceptJs, tokenize, type BankInput } from "@/lib/accept";
import { CardFields, cardholderOf, emptyCardForm, type CardForm } from "@/components/card-fields";
import { debitDaysAfterShip, MULTI_SHIPMENT_LABEL, MULTI_SHIPMENT_NOTICE, termsLabel } from "@/lib/payment-terms";
import { Net30AgreementFields } from "@/components/net30-agreement";

/** "saved": the card or bank account on file (Account → Saved card). */
type Method = "card" | "ach" | "check" | "terms" | "saved";
/** The saved cards and bank accounts, default first; `stores`: the brand accounts each is saved in. */
type SavedMethods = { id: string; label: string; method: "card" | "ach"; stores: string[]; isDefault: boolean }[];

/** Net terms for this dealer (Admin → Dealers), from getTermsStatus. */
export type CheckoutTerms = {
  days: number;
  dueLabel: string;
  available: boolean;
  reason?: string;
  creditAvailable: number | null;
  /** Set when the dealer hasn't signed the current Net 30 agreement: they sign it before ordering on terms. */
  agreement: { business: string; fflNumber: string | null } | null;
} | null;

const METHOD_LABEL: Record<Method, string> = { card: "Credit card", ach: "ACH (bank account)", check: "Mailed check", terms: "Net terms", saved: "Saved card" };
const ORDER: Method[] = ["terms", "saved", "card", "ach", "check"];
const emptyBank: BankInput = { routingNumber: "", accountNumber: "", nameOnAccount: "", accountType: "businessChecking" };

/** One brand's part of the order: each brand is paid on its own, to its own account. */
type Group = { store: string; name: string; items: number; cents: number; online: boolean; methods: Method[] };

export function CheckoutForm({
  settings,
  defaultAddress,
  hasSavedAddress,
  acceptJs,
  terms,
  preferred,
  brandNames,
  savedMethods,
}: {
  /** The saved cards and bank accounts (Account → Payments). */
  savedMethods: SavedMethods;
  /** The dealer's preferred method (Billing details), selected first when available. */
  preferred?: Method | null;
  settings: PaymentSettings;
  terms: CheckoutTerms;
  defaultAddress: Address;
  /** True when defaultAddress is their saved shipping address (not a guess from billing or the profile). */
  hasSavedAddress: boolean;
  /** Accept.js keys for each brand that takes card/ACH (its own Authorize.net account). */
  acceptJs: AcceptJsConfig;
  brandNames: Record<string, string>;
}) {
  const cart = useCart();
  const router = useRouter();
  const [address, setAddress] = useState<Address>(defaultAddress);
  /** Save the ship-to as their shipping address after the order goes through. On when nothing is saved yet. */
  const [saveAddress, setSaveAddress] = useState(!hasSavedAddress);
  const addressChanged = JSON.stringify(address) !== JSON.stringify(defaultAddress);
  const [poNumber, setPoNumber] = useState("");
  /** Ship items as they're ready (each shipment debited on its own) instead of all at once. */
  const [multiShip, setMultiShip] = useState(false);
  const [card, setCard] = useState<CardForm>(() => emptyCardForm(`${defaultAddress.firstName} ${defaultAddress.lastName}`.trim()));
  const [bank, setBank] = useState<BankInput>(emptyBank);
  /** The method picked for each brand (or for the whole order when split payments are off). */
  const [picked, setPicked] = useState<Record<string, Method>>({});
  // Which saved card or bank account pays ("saved"); the default until they pick another.
  const [savedId, setSavedId] = useState(savedMethods[0]?.id);
  const chosen = savedMethods.find((x) => x.id === savedId) ?? savedMethods[0];
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** What the Place order button says while working: tokenizing payment details, then placing the order. */
  const [phase, setPhase] = useState<"securing" | "placing">("placing");

  // Discount code. A code applied to a different cart (items or quantities changed) is set
  // aside until the dealer applies it again, so the total shown is never out of date.
  const cartKey = cart.lines.map((l) => `${l.id}x${l.quantity}`).join(",");
  const [codeInput, setCodeInput] = useState("");
  const [applied, setApplied] = useState<{ code: string; discount: number; byStore: Record<string, number>; cartKey: string } | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const discount = applied && applied.cartKey === cartKey ? applied : null;
  const staleCode = applied && applied.cartKey !== cartKey ? applied.code : null;

  async function applyCode(code: string) {
    if (!code.trim()) return;
    setApplying(true);
    setCodeError(null);
    try {
      const res = await fetch("/api/discount-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim(), lines: cart.lines.map((l) => ({ id: l.id, quantity: l.quantity })) }),
      });
      const r = await res.json();
      if (!r.ok) {
        setApplied(null);
        setCodeError(r.error ?? "That code isn't valid.");
      } else {
        setApplied({ code: r.code, discount: r.discount, byStore: r.byStore ?? {}, cartKey });
        setCodeInput("");
      }
    } catch {
      setCodeError("Couldn't check that code. Try again.");
    } finally {
      setApplying(false);
    }
  }

  // --- Each brand's part, what it can be paid with, and what was picked ---
  const groups: Group[] = [...Map.groupBy(cart.lines, (l) => l.store)].map(([store, ls]) => {
    const online = Boolean(acceptJs.merchants[store]);
    const goods = ls.reduce((s, l) => s + Math.round(l.unitPrice * 100) * l.quantity, 0);
    return {
      store,
      name: brandNames[store] ?? ls[0]!.brandName,
      items: ls.reduce((s, l) => s + l.quantity, 0),
      cents: Math.max(0, goods - Math.round((discount?.byStore[store] ?? 0) * 100)),
      online,
      methods: ORDER.filter(
        (m) =>
          (m === "terms" && terms?.available) ||
          (m === "saved" && online && Boolean(chosen?.stores.includes(store)) && (chosen?.method === "card" ? settings.enableCard : settings.enableAch)) ||
          (m === "card" && settings.enableCard && online) ||
          (m === "ach" && settings.enableAch && online) ||
          (m === "check" && settings.enableCheck),
      ),
    };
  });
  const split = settings.allowSplit && groups.length > 1;
  // Split payments off: one method for the whole order, so only what every brand takes.
  const common = ORDER.filter((m) => groups.every((g) => g.methods.includes(m)));
  // Prefers card or ACH? Then the saved one of that kind, so they don't retype it.
  const savedKind = chosen?.method;
  const pickDefault = (options: Method[]) =>
    preferred && preferred === savedKind && options.includes("saved") ? "saved" : preferred && options.includes(preferred) ? preferred : options[0];
  const methodOf = (g: Group): Method | undefined => {
    const options = split ? g.methods : common;
    const chosen = picked[split ? g.store : "*"];
    return chosen && options.includes(chosen) ? chosen : pickDefault(options);
  };
  const paysByCard = (g: Group) => methodOf(g) === "card" || (methodOf(g) === "saved" && chosen?.method === "card");
  const feeOf = (g: Group) => (paysByCard(g) ? cardFeeCents(g.cents, settings.cardFeePercent) : 0);
  const unpayable = groups.filter((g) => !methodOf(g));
  const using = (m: Method) => groups.filter((g) => g.cents > 0 && methodOf(g) === m);

  const subtotal = Math.round(cart.total * 100) / 100;
  const totalGoods = Math.round((subtotal - (discount?.discount ?? 0)) * 100) / 100;
  const feeTotal = groups.reduce((s, g) => s + feeOf(g), 0) / 100;
  const total = Math.round((totalGoods + feeTotal) * 100) / 100;

  // Load Accept.js as soon as card or ACH is picked, so it is ready by the time they pay.
  const needsAccept = using("card").length > 0 || using("ach").length > 0;
  useEffect(() => {
    if (needsAccept) loadAcceptJs(acceptJs.url).catch(() => {});
  }, [needsAccept, acceptJs.url]);

  if (!cart.lines.length) {
    return (
      <div className="card text-center">
        <p>Your cart is empty.</p>
        <Link href="/inventory" className="btn mt-4">Browse inventory</Link>
      </div>
    );
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    // The Net 30 agreement fields, when shown (signing at the first order on terms).
    const form = new FormData(e.currentTarget);
    const net30Agreement =
      using("terms").length > 0 && terms?.agreement
        ? { agree: form.get("net30Agree") === "on", name: String(form.get("net30Signature") ?? ""), title: String(form.get("net30Title") ?? "") }
        : undefined;
    if (unpayable.length) {
      setError(`There's no way to pay for ${unpayable.map((g) => g.name).join(" and ")} right now. Please contact us.`);
      return;
    }
    setSubmitting(true);
    setPhase(needsAccept ? "securing" : "placing");
    try {
      if (needsAccept) await loadAcceptJs(acceptJs.url);
      // A card or bank token only works with the account it was made for, so the same card is
      // tokenized once for each brand it pays.
      const holder = using("card").length ? cardholderOf(card, address) : null;
      const payments = [];
      for (const g of groups) {
        const method = methodOf(g)!;
        const keys = acceptJs.merchants[g.store];
        if (g.cents > 0 && (method === "card" || method === "ach")) {
          if (!keys) throw new Error(`${g.name} doesn't take card or bank payments.`);
          const token = method === "card" ? await tokenize(keys, { card: holder!.card }) : await tokenize(keys, { bank });
          payments.push({ store: g.store, method, token, ...(method === "card" ? { cardholder: holder!.holder } : {}) });
        } else payments.push({ store: g.store, method, ...(method === "saved" && chosen ? { savedId: chosen.id } : {}) });
      }
      setPhase("placing");
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines: cart.lines.map((l) => ({ id: l.id, quantity: l.quantity })),
          shipping: address,
          poNumber: poNumber || undefined,
          allowMultipleShipments: multiShip,
          saveAddress: saveAddress && (!hasSavedAddress || addressChanged),
          discountCode: discount?.code,
          payments,
          net30Agreement,
        }),
      });
      const result = await res.json();
      if (!result.ok) throw new Error(result.error ?? "Checkout failed.");
      cart.clear();
      router.push(`/orders/${result.orderId}?placed=1`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
      setSubmitting(false);
    }
  }

  const field = (key: keyof Address, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label">{label}</label>
      <input className="input" value={address[key] ?? ""} onChange={(e) => setAddress({ ...address, [key]: e.target.value })} {...props} />
    </div>
  );
  const savedLabel = chosen?.label;
  const methodName = (m: Method) =>
    m === "terms" && terms ? termsLabel(terms.days) : m === "saved" && savedLabel ? `Saved: ${savedLabel}` : METHOD_LABEL[m];
  const names = (gs: Group[]) => gs.map((g) => g.name).join(" and ");
  const offline = groups.filter((g) => !g.online);

  return (
    <form onSubmit={submit} className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">Checkout</h1>

        <section className="card space-y-4">
          <h2 className="font-semibold">Ship to</h2>
          <div className="grid grid-cols-2 gap-3">
            {field("firstName", "First name", { required: true })}
            {field("lastName", "Last name", { required: true })}
          </div>
          {field("company", "Business")}
          {field("address1", "Address", { required: true })}
          {field("address2", "Address line 2")}
          <div className="grid grid-cols-3 gap-3">
            {field("city", "City", { required: true })}
            {/* Same rules as the server (src/lib/orders.ts), so mistakes are caught before submitting. */}
            {field("state", "State", { required: true, minLength: 2, maxLength: 2, pattern: "[A-Za-z]{2}", title: "2-letter state code, e.g. ID", placeholder: "ID" })}
            {field("postcode", "ZIP", { required: true, pattern: "[0-9]{5}(-[0-9]{4})?", title: "5-digit ZIP code, e.g. 83814", inputMode: "numeric", maxLength: 10 })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="ship-phone">Phone</label>
              <PhoneInput id="ship-phone" value={address.phone ?? ""} onChange={(phone) => setAddress((a) => ({ ...a, phone }))} autoComplete="shipping tel" />
            </div>
            <div>
              <label className="label">PO number (optional)</label>
              <input className="input" value={poNumber} onChange={(e) => setPoNumber(e.target.value)} />
            </div>
          </div>
          {(!hasSavedAddress || addressChanged) && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} />
              {hasSavedAddress ? "Update my saved shipping address to this one" : "Save as my shipping address for next time"}
            </label>
          )}
          <MultiShipmentCheckbox checked={multiShip} onChange={setMultiShip} />
        </section>

        <section className="card space-y-4">
          <div>
            <h2 className="font-semibold">Payment</h2>
            {groups.length > 1 && <p className="text-sm text-muted">Each brand is paid separately, so you&apos;ll see a separate charge from each.</p>}
          </div>

          {offline.length > 0 && (settings.enableCard || settings.enableAch) && (
            <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="icon-[lucide--info] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {names(offline)} {offline.length === 1 ? "takes" : "take"} {settings.enableCheck ? "mailed checks" : ""}
                {settings.enableCheck && terms?.available ? " or " : ""}
                {terms?.available ? "invoicing" : ""} for now, not cards{settings.enableAch ? " or ACH" : ""}.
              </span>
            </p>
          )}
          {terms && !terms.available && terms.reason && (
            <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="icon-[lucide--file-clock] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Invoicing is paused: {terms.reason}{" "}
                <Link href="/billing" className="font-medium underline">Go to Billing</Link>
              </span>
            </p>
          )}
          {unpayable.length > 0 && (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
              {split ? `There's no way to pay for ${names(unpayable)} right now` : "There's no single payment method every brand in your cart takes"}, so this order can&apos;t be placed. Please contact us.
            </p>
          )}

          {/* How each brand is paid (or one choice for the whole order). */}
          {split ? (
            <ul className="divide-y divide-line rounded-md border border-line">
              {groups.map((g) => {
                const m = methodOf(g);
                const fee = feeOf(g);
                return (
                  <li key={g.store} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{g.name}</p>
                      <p className="text-xs text-muted">
                        {g.items} item{g.items === 1 ? "" : "s"} · {usd(g.cents / 100)}
                        {fee > 0 && <span className="text-fg"> + {usd(fee / 100)} card fee</span>}
                      </p>
                    </div>
                    {g.methods.length > 0 && (
                      <select
                        className="input w-auto"
                        aria-label={`Pay ${g.name} with`}
                        value={m}
                        onChange={(e) => setPicked((p) => ({ ...p, [g.store]: e.target.value as Method }))}
                      >
                        {g.methods.map((x) => <option key={x} value={x}>{methodName(x)}</option>)}
                      </select>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            common.length > 0 && (
              <div className="max-w-xs">
                <label className="label" htmlFor="pay-with">Pay with</label>
                <select id="pay-with" className="input" value={methodOf(groups[0]!)} onChange={(e) => setPicked({ "*": e.target.value as Method })}>
                  {common.map((x) => <option key={x} value={x}>{methodName(x)}</option>)}
                </select>
              </div>
            )
          )}

          {using("card").length > 0 && (
            <div className="space-y-3 rounded-md border border-line p-4">
              <div>
                <h3 className="font-medium">Card details</h3>
                <p className="text-xs text-muted">
                  {groups.length > 1 && <>Charged separately for {names(using("card"))}. </>}
                  {settings.cardFeePercent > 0 && <>A {feeLabel(settings.cardFeePercent)} card processing fee is added to card payments. Pay by check{settings.enableAch ? " or ACH" : ""} to avoid it.</>}
                </p>
              </div>
              <CardFields idPrefix="card" value={card} onChange={setCard} sameAs={address} />
            </div>
          )}
          {using("saved").length > 0 && (
            <div className="flex items-start gap-2 rounded bg-panel p-3 text-sm">
              <span className="icon-[lucide--credit-card] mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <div>
                <p>
                  {groups.length > 1 && using("saved").length < groups.length ? `${names(using("saved"))}: ` : ""}
                  {savedKind === "ach"
                    ? <>Your saved bank account ({savedLabel}) is debited now and the payment voided if the order isn&apos;t approved.</>
                    : <>Your saved card ({savedLabel}) is authorized now and charged once the order is approved.</>}                  
                </p>
                {savedMethods.length > 1 && (
                  <div className="mt-2 max-w-xs">
                    <label className="label" htmlFor="saved-choice">Use</label>
                    <select id="saved-choice" className="input" value={chosen?.id} onChange={(e) => setSavedId(e.target.value)}>
                      {savedMethods.map((x) => (
                        <option key={x.id} value={x.id}>{x.label}{x.isDefault ? " (default)" : ""}</option>
                      ))}
                    </select>
                  </div>
                )}
                <Link href="/account?tab=payments#payment-method" className="mt-1 inline-block text-xs text-muted underline hover:text-fg">Manage saved payment methods</Link>
              </div>
            </div>
          )}
          {using("ach").length > 0 && (
            <div className="space-y-3 rounded-md border border-line p-4">
              <div>
                <h3 className="font-medium">Bank account</h3>
                {groups.length > 1 && <p className="text-xs text-muted">Debited separately for {names(using("ach"))}.</p>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input className="input col-span-2" placeholder="Name on account *" value={bank.nameOnAccount} onChange={(e) => setBank({ ...bank, nameOnAccount: e.target.value })} required />
                <input className="input" placeholder="Routing number *" inputMode="numeric" value={bank.routingNumber} onChange={(e) => setBank({ ...bank, routingNumber: e.target.value })} required />
                <input className="input" placeholder="Account number *" inputMode="numeric" value={bank.accountNumber} onChange={(e) => setBank({ ...bank, accountNumber: e.target.value })} required />
                <select className="input col-span-2" value={bank.accountType} onChange={(e) => setBank({ ...bank, accountType: e.target.value as BankInput["accountType"] })}>
                  <option value="businessChecking">Business checking</option>
                  <option value="checking">Checking</option>
                  <option value="savings">Savings</option>
                </select>
                <p className="col-span-2 text-xs text-muted">Items paid by ACH ship once the payment settles, usually a few business days.</p>
              </div>
            </div>
          )}
          {using("terms").length > 0 && terms && (
            <div className="space-y-1 rounded bg-panel p-3 text-sm">
              <p className="flex items-center gap-1.5 font-medium">
                <span className="icon-[lucide--file-clock] h-4 w-4 text-accent" aria-hidden="true" /> {termsLabel(terms.days)}: {groups.length > 1 ? `${names(using("terms"))} is` : "your order is"} auto-debited {debitDaysAfterShip(terms.days)} days after the ship date, per shipment.
              </p>
              <p className="text-muted">
                Your payment method on file is debited {debitDaysAfterShip(terms.days)} days after each shipment&apos;s ship date, for that shipment&apos;s items only, not the full order total.
                You can also pay early from the Billing page.
              </p>
              {terms.creditAvailable !== null && <p className="text-muted">Available credit: <strong className="text-fg">{usd(terms.creditAvailable)}</strong></p>}
            </div>
          )}
          {using("terms").length > 0 && terms?.agreement && (
            <Net30AgreementFields
              business={terms.agreement.business}
              fflNumber={terms.agreement.fflNumber}
              intro={<p>Before your first order on {termsLabel(terms.days)}, please read and sign our agreement. You only need to do this once.</p>}
            />
          )}
          {using("check").length > 0 && (
            <div className="rounded bg-panel p-3 text-sm">
              <p>{groups.length > 1 ? `${names(using("check"))} is` : "Your order "} has been placed.</p>
              {settings.checkPayableTo && <p className="mt-1">Please make checks payable to: <strong>{settings.checkPayableTo}</strong></p>}
              {settings.checkMailingAddress && <p className="mt-1 whitespace-pre-line text-muted">{settings.checkMailingAddress}</p>}
            </div>
          )}
          {settings.checkoutNote && <p className="text-xs text-muted">{settings.checkoutNote}</p>}
        </section>
      </div>

      <aside className="card h-fit space-y-3">
        <h2 className="font-semibold">Order summary</h2>
        <ul className="space-y-2 text-sm">
          {cart.lines.map((l) => (
            <li key={l.id} className="flex justify-between gap-3">
              <span>{l.quantity} × {l.name}<span className="block text-xs text-muted">{l.brandName}</span></span>
              <span>{usd(l.unitPrice * l.quantity)}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-2 border-t border-line pt-3">
          {discount ? (
            <div className="flex animate-fade-up items-start justify-between gap-2 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 font-semibold text-green-800">
                  <span className="icon-[lucide--ticket-percent] h-4 w-4" aria-hidden="true" /> {discount.code}
                </span>
              </span>
              <button type="button" onClick={() => setApplied(null)} className="text-xs text-green-800/80 underline hover:text-green-900">Remove</button>
            </div>
          ) : (
            <div>
              <label className="label" htmlFor="discount-code">Discount code</label>
              <div className="flex gap-2">
                <input
                  id="discount-code"
                  className="input uppercase placeholder:normal-case"
                  placeholder="Enter code"
                  value={codeInput}
                  maxLength={30}
                  onChange={(e) => setCodeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void applyCode(codeInput);
                    }
                  }}
                />
                <button type="button" className="btn-ghost shrink-0" disabled={applying || !codeInput.trim()} onClick={() => applyCode(codeInput)}>
                  {applying ? <span className="icon-[lucide--loader-circle] h-4 w-4 animate-spin" aria-hidden="true" /> : "Apply"}
                </button>
              </div>
              {codeError && <p role="alert" className="mt-1 text-xs text-red-700">{codeError}</p>}
              {staleCode && (
                <p className="mt-1 text-xs text-amber-800">
                  Your cart changed.{" "}
                  <button type="button" className="underline" onClick={() => applyCode(staleCode)}>Re-apply {staleCode}</button>
                </p>
              )}
            </div>
          )}
          <div className="flex justify-between text-sm text-muted">
            <span>Subtotal</span>
            <span>{usd(subtotal)}</span>
          </div>
          {discount && (
            <div className="flex justify-between text-sm font-medium text-green-700">
              <span>Discount</span>
              <span>−{usd(discount.discount)}</span>
            </div>
          )}
          {feeTotal > 0 && (
            <div className="flex justify-between text-sm text-muted">
              <span>Card fee ({feeLabel(settings.cardFeePercent)})</span>
              <span>{usd(feeTotal)}</span>
            </div>
          )}
        </div>
        <div className="flex justify-between border-t border-line pt-3 text-lg font-semibold">
          <span>Total</span>
          <span key={total} className="animate-fade-in">{usd(total)}</span>
        </div>
        <p className="text-xs text-muted">Dealer orders are tax-exempt. Shipping is invoiced separately.</p>
        {error && <p className="rounded bg-red-50 p-2 text-sm text-red-800">{error}</p>}
        <button
          className={`btn-accent relative w-full overflow-hidden ${submitting ? "cursor-wait disabled:opacity-100" : ""}`}
          disabled={submitting || unpayable.length > 0}
          aria-busy={submitting}
        >
          {submitting ? (
            <>
              {/* A light sweeping across the button while the order goes through. */}
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-1/3 animate-[sync-slide_1.4s_ease-in-out_infinite] bg-linear-to-r from-transparent via-white/30 to-transparent" />
              <span className="icon-[lucide--loader-circle] h-4 w-4 animate-spin" aria-hidden="true" />
              <span key={phase} className="animate-fade-in">{phase === "securing" ? "Securing payment…" : "Placing order…"}</span>
            </>
          ) : (
            "Place order"
          )}
        </button>
        <p className="sr-only" aria-live="polite">{submitting ? (phase === "securing" ? "Securing payment details" : "Placing your order") : ""}</p>
        <p className="text-xs text-muted">Card and bank details go straight to Authorize.net and are never stored by the portal.</p>
      </aside>
    </form>
  );
}

/**
 * "Allow multiple shipments". Ticking it opens a pop-up explaining that each shipment is
 * auto-debited on its own; it only stays ticked once the dealer agrees. Unticking needs no
 * confirmation (shipping in full is the default).
 */
function MultiShipmentCheckbox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = (agree: boolean) => {
    dialog.current?.close();
    onChange(agree);
  };
  return (
    <>
      <label className="flex items-start gap-2 border-t border-line pt-4 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={checked}
          onChange={(e) => {
            if (e.target.checked) dialog.current?.showModal();
            else onChange(false);
          }}
        />
        <span>{MULTI_SHIPMENT_LABEL}</span>
      </label>
      <dialog
        ref={dialog}
        aria-labelledby="multi-ship-title"
        // Esc or clicking outside: same as Cancel.
        onCancel={() => onChange(false)}
        onClick={(e) => e.target === e.currentTarget && close(false)}
        className="m-auto max-w-md rounded-lg border border-line bg-surface p-0 shadow-xl backdrop:bg-black/40"
      >
        <div className="space-y-4 p-5 text-sm">
          <h2 id="multi-ship-title" className="flex items-center gap-2 text-base font-semibold">
            <span className="icon-[lucide--package-open] h-5 w-5 text-accent" aria-hidden="true" /> Multiple shipments
          </h2>
          <p>{MULTI_SHIPMENT_NOTICE}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => close(false)}>Cancel</button>
            <button type="button" className="btn" autoFocus onClick={() => close(true)}>I agree</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
