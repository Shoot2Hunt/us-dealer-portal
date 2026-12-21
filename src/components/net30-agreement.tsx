"use client";

import { useSyncExternalStore } from "react";
import { NET30_AGREEMENT_PATH, NET30_AGREEMENT_READY, NET30_DAYS, NET30_DEBIT_TERMS } from "@/lib/payment-terms";

/**
 * Signing the Net 30 Dealer Credit Terms Agreement: the PDF, an "I agree" box, and the
 * signer's typed name and title. Used at signup (asking for Net 30) and at checkout (picking
 * Net terms without having signed). Plain named inputs (net30Agree, net30Signature,
 * net30Title) read from the surrounding form; the server checks them again
 * (parseNet30Signature in src/lib/payment-terms.ts).
 */
export function Net30AgreementFields({ business, fflNumber, intro }: { business: string; fflNumber?: string | null; intro?: React.ReactNode }) {
  const today = useSyncExternalStore(noopSubscribe, () => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }), () => null);
  const who = business.trim() || "my business";
  return (
    <div className="animate-fade-up space-y-3 rounded-md bg-panel p-3 text-sm">
      <h3 className="font-medium">Net {NET30_DAYS} Dealer Credit Terms Agreement</h3>
      {intro}
      <p>
        Net {NET30_DAYS} payment is due <strong>per shipment</strong>. {NET30_DEBIT_TERMS} Payment more than 7 days late revokes Net {NET30_DAYS}, and it can&apos;t be reinstated.
      </p>
      {NET30_AGREEMENT_READY && (
        <>
          <iframe src={NET30_AGREEMENT_PATH} title={`Net ${NET30_DAYS} Dealer Credit Terms Agreement`} className="h-96 w-full rounded border border-line bg-surface" />
          <a href={NET30_AGREEMENT_PATH} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
            <span className="icon-[lucide--file-text] h-4 w-4" aria-hidden="true" /> Open the agreement (PDF)
          </a>
        </>
      )}
      <label className="flex items-start gap-2">
        <input type="checkbox" name="net30Agree" required className="mt-1" />
        <span>
          I am authorized to sign for {who}
          {fflNumber ? ` (FFL ${fflNumber})` : ""}, and I have read and agree to the Net {NET30_DAYS} Dealer Credit Terms Agreement on its behalf.
        </span>
      </label>
      {/* items-end: the two boxes stay level even if a label wraps on a narrow screen. */}
      <div className="grid grid-cols-2 items-end gap-3">
        <div>
          <label className="label" htmlFor="net30Signature">Signature</label>
          <input className="input font-serif italic placeholder:font-sans placeholder:not-italic" id="net30Signature" name="net30Signature" required minLength={2} maxLength={100} autoComplete="off" placeholder="Type your full name" />
        </div>
        <div>
          <label className="label" htmlFor="net30Title">Title</label>
          <input className="input" id="net30Title" name="net30Title" required minLength={2} maxLength={80} placeholder="e.g. Owner" autoComplete="organization-title" />
        </div>
      </div>
      <p className="text-xs text-muted">Typing your full name above signs the agreement electronically{today ? `, dated ${today}` : ""}.</p>
    </div>
  );
}

const noopSubscribe = () => () => {};
