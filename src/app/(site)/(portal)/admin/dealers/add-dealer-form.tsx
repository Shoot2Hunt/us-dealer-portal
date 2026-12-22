"use client";

import { useState } from "react";
import { FileField, type UploadedFile } from "@/components/file-field";
import { PendingButton } from "@/components/pending-button";
import { createDealer } from "../actions";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
/** Matches MAX_LICENSE_FILE_BYTES in src/lib/license-docs.ts (checked again on the server). */
const MAX_FILE_BYTES = 4 * 1024 * 1024;

/** Tiers to offer, lowest first (from getTiers). */
export type TierOption = { id: string; name: string; percentOff: number };

/**
 * Super admins: add a dealer by hand, approved straight away. FFL and SOT copies upload on
 * their own as soon as they're picked (like Request access), so two large scans never hit the
 * request size limit; the form sends only their ids and createDealer attaches them.
 */
export function AddDealerForm({ tiers }: { tiers: TierOption[] }) {
  const [ffl, setFfl] = useState<UploadedFile | null>(null);
  const [sot, setSot] = useState<UploadedFile | null>(null);
  const [net30, setNet30] = useState(false);

  return (
    <details className="group rounded-xl border-2 border-accent/40 bg-accent/5 p-4 text-sm shadow-sm open:bg-accent/[0.03]">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-base font-semibold text-accent [&::-webkit-details-marker]:hidden">
        <span className="icon-[lucide--user-plus] h-5 w-5" aria-hidden="true" />
        Add a dealer
        <span className="text-sm font-normal text-muted">Immediately approve a dealer.</span>
        <span className="icon-[lucide--chevron-down] ml-auto h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <form action={createDealer} className="mt-4 grid gap-3 md:grid-cols-3 md:items-start">
        <label className="block">First name<span className="text-red-600" aria-hidden="true"> *</span> <input name="firstName" className="input mt-1" required maxLength={50} autoComplete="off" /></label>
        <label className="block">Last name<span className="text-red-600" aria-hidden="true"> *</span> <input name="lastName" className="input mt-1" required maxLength={50} autoComplete="off" /></label>
        <label className="block">Email<span className="text-red-600" aria-hidden="true"> *</span> <input name="email" type="email" className="input mt-1" required maxLength={200} /></label>
        <label className="block">Company <input name="company" className="input mt-1" maxLength={200} /></label>
        <label className="block">Phone <input name="phone" type="tel" className="input mt-1" maxLength={40} /></label>
        <label className="block">FFL number <input name="fflNumber" className="input mt-1" maxLength={40} /></label>
        <label className="block">FFL expires <input name="fflExpires" type="date" className="input mt-1" /></label>
        <label className="block" title="Automatic follows their paid spend. Pick a tier to keep them in it whatever they spend.">
          Tier
          <select name="tierOverride" defaultValue="" className="input mt-1">
            <option value="">Automatic (from spend)</option>
            {tiers.map((t) => (
              <option key={t.id} value={t.id}>{t.name} · {t.percentOff ? `${t.percentOff}% off` : "standard"}</option>
            ))}
          </select>
        </label>

        <fieldset className="grid gap-3 rounded-md border border-line bg-panel/50 p-3 md:col-span-3 md:grid-cols-6">
          <legend className="px-1 font-medium">Shipping address <span className="font-normal text-muted">(optional: leave blank, or fill in every * field)</span></legend>
          <label className="block md:col-span-4">Street address<span className="text-red-600" aria-hidden="true"> *</span> <input name="ship_address1" className="input mt-1" autoComplete="off" maxLength={200} /></label>
          <label className="block md:col-span-2">Apt, suite, unit <input name="ship_address2" className="input mt-1" autoComplete="off" maxLength={200} /></label>
          <label className="block md:col-span-3">City<span className="text-red-600" aria-hidden="true"> *</span> <input name="ship_city" className="input mt-1" autoComplete="off" maxLength={100} /></label>
          <label className="block md:col-span-1">State<span className="text-red-600" aria-hidden="true"> *</span> <input name="ship_state" className="input mt-1 uppercase" autoComplete="off" maxLength={2} placeholder="TX" /></label>
          <label className="block md:col-span-2">ZIP code<span className="text-red-600" aria-hidden="true"> *</span> <input name="ship_postcode" className="input mt-1" autoComplete="off" inputMode="numeric" maxLength={10} /></label>
          <p className="text-xs text-muted md:col-span-6">Their default at checkout, using the name, company and phone above. They can change it on their Account page.</p>
        </fieldset>

        <div className="space-y-2 rounded-md border border-line bg-panel/50 p-3 md:col-span-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
          <div className="space-y-2">
            <FileField id="add-dealer-ffl" label="FFL copy" kind="ffl" value={ffl} onChange={setFfl} accept={ACCEPT} maxBytes={MAX_FILE_BYTES} hint="PDF, JPG, PNG or WebP, up to 4MB." />
          </div>
          <div className="space-y-2">
            <FileField id="add-dealer-sot" label="SOT copy" kind="sot" value={sot} onChange={setSot} accept={ACCEPT} maxBytes={MAX_FILE_BYTES} hint="PDF, JPG, PNG or WebP, up to 4MB." />
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">SOT expires <input name="sotExpires" type="date" className="input mt-1" /></label>
              <label className="flex items-center gap-2 pb-2"><input type="checkbox" name="sotVerified" /> SOT verified</label>
            </div>
          </div>
        </div>
        <input type="hidden" name="fflUploadId" value={ffl?.id ?? ""} />
        <input type="hidden" name="sotUploadId" value={sot?.id ?? ""} />

        <div className="flex flex-wrap items-start gap-x-6 gap-y-3 md:col-span-3">
          <label className="flex max-w-md items-start gap-2">
            <input type="checkbox" name="net30" className="mt-1" checked={net30} onChange={(e) => setNet30(e.target.checked)} />
            <span>
              <span className="font-medium">Net 30</span>
              <span className="block text-xs text-muted">They can pay by invoice, due in 30 days. Their WooCommerce role becomes Net 30 Dealer.</span>
            </span>
          </label>
          {net30 && (
            <label className="block" title="Most they can owe on invoices at once. Blank = no limit.">
              Credit limit ($)
              <input name="creditLimit" inputMode="decimal" placeholder="No limit" className="input mt-1 w-40" autoFocus />
              <span className="mt-1 block text-xs text-muted">Most they can owe at once. Blank = no limit.</span>
            </label>
          )}
        </div>
        <label className="flex items-center gap-2 md:col-span-2 md:self-center">
          <input type="checkbox" name="sendInvite" defaultChecked /> Send a welcome email with a link to set their password
        </label>
        <PendingButton pendingText="Adding…" className="btn md:justify-self-end">Add dealer</PendingButton>
        <p className="text-xs text-muted md:col-span-3">Set their brands and terms in their card once added.</p>
      </form>
    </details>
  );
}
