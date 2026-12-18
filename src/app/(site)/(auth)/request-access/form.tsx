"use client";

import { startTransition, useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Captcha } from "@/components/captcha";
import { requestAccess } from "../actions";
import { PhoneInput } from "@/components/phone-input";
import { FileField, type UploadedFile } from "@/components/file-field";
import { EXPIRY_LIMITS, expiryProblem, type LicenseKind } from "@/lib/license-dates";
import { writeDraftCookie, type Draft, type DraftFields, type DraftFiles } from "./draft";
import { AUTO_DEBIT_METHODS, NET30_DAYS, NET30_DEBIT_TERMS } from "@/lib/payment-terms";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
/**
 * Matches MAX_LICENSE_FILE_BYTES in src/lib/license-docs.ts (checked again on the server).
 * Each file uploads on its own request, and Vercel caps a request at 4.5MB, so 4MB is the most.
 */
const MAX_FILE_BYTES = 4 * 1024 * 1024;

type Fields = DraftFields;
type Files = DraftFiles;

export function RequestAccessForm({
  brand,
  intro,
  initialDraft,
  captchaKey,
  agreementUrl,
}: {
  brand: string;
  intro: string;
  initialDraft: Draft;
  captchaKey: string | null;
  /** The Net 30 payment agreement PDF, or null until it's been added to the site. */
  agreementUrl: string | null;
}) {
  const [state, dispatch, pending] = useActionState(requestAccess, undefined);
  // Starts from the draft cookie the server read, so a refresh keeps everything (draft.ts).
  const [fields, setFields] = useState<Fields>(initialDraft.fields);
  const [files, setFiles] = useState<Files>(initialDraft.files);
  const [fileErrors, setFileErrors] = useState<Partial<Record<keyof Files, string>>>({});
  const [touched, setTouched] = useState<Partial<Record<LicenseKind, boolean>>>({});

  // Save as they type and upload; clear once sent (the server clears it too).
  useEffect(() => {
    writeDraftCookie(state?.ok ? null : { fields, files });
  }, [fields, files, state]);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields((f) => ({ ...f, [key]: value }));
  const setFile = (key: keyof Files) => (file: UploadedFile | null) => {
    setFiles((f) => ({ ...f, [key]: file }));
    setFileErrors((e) => ({ ...e, [key]: undefined }));
  };

  function submit(e: React.SyntheticEvent<HTMLFormElement>) {
    // Submitted by hand rather than with <form action>, which would clear every field
    // whenever the server sends back an error.
    e.preventDefault();
    const missing: Partial<Record<keyof Files, string>> = {};
    if (!files.fflFile) missing.fflFile = "Upload a copy of your FFL.";
    if (!files.sotFile) missing.sotFile = "Upload a copy of your SOT.";
    if (missing.fflFile || missing.sotFile) {
      setFileErrors(missing);
      return;
    }
    const data = new FormData(e.currentTarget);
    data.set("fflUploadId", files.fflFile!.id);
    data.set("sotUploadId", files.sotFile!.id);
    startTransition(() => dispatch(data));
  }

  if (state?.ok) {
    return (
      <div className="mt-5 space-y-2 rounded-md bg-panel p-4 text-sm">
        <p>Thanks, your request was sent. Check your email for a link to set your password: you can sign in and start ordering right away. Your orders are held until we&apos;ve verified your FFL and SOT.</p>
        {fields.net30 && <p>We&apos;ve received your signed Net 30 agreement. Once your Net 30 request is approved, Net 30 shows up as a payment option at checkout.</p>}
        {state.notice && <p className="text-muted">{state.notice}</p>}
      </div>
    );
  }

  const text = (key: keyof Fields) => ({
    id: key,
    name: key,
    value: fields[key] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value),
  });

  return (
    <>
    {/* Only while filling in the form: once it's sent, the box that replaces it says what happens next. */}
    <p className="mt-1 text-sm text-muted">{intro}</p>
    <form onSubmit={submit} className="mt-5 space-y-4">
      <Captcha siteKey={captchaKey} action="requestAccess" />
      {/* Every request goes to the portal's own brand: there's nothing to choose. */}
      <input type="hidden" name="brandSlug" value={brand} />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="name">Your name</label>
          <input className="input" {...text("name")} required minLength={2} maxLength={100} autoComplete="name" />
        </div>
        <div>
          <label className="label" htmlFor="phone">Phone</label>
          <PhoneInput id="phone" name="phone" value={fields.phone} onChange={(v) => set("phone", v)} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input className="input" {...text("email")} type="email" required maxLength={200} autoComplete="email" />
      </div>
      <div>
        <label className="label" htmlFor="company">Business name</label>
        <input className="input" {...text("company")} required minLength={2} maxLength={120} autoComplete="organization" />
      </div>

      {(["ffl", "sot"] as const).map((kind) => {
        const KIND = kind.toUpperCase();
        const numberKey = `${kind}Number` as const;
        const expiresKey = `${kind}Expires` as const;
        const fileKey = `${kind}File` as const;
        const problem = expiryProblem(kind, fields[expiresKey], new Date(), 0);
        return (
          <section key={kind} className="space-y-3 border-t border-line pt-4">
            <h2 className="text-sm font-semibold">{KIND}</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor={numberKey}>{kind === "ffl" ? "FFL number" : "SOT number / EIN"}</label>
                <input className="input" {...text(numberKey)} required minLength={5} maxLength={40} pattern="[A-Za-z0-9 -]+" title="Letters, numbers and dashes" />
              </div>
              <div>
                <label className="label" htmlFor={expiresKey}>{KIND} expires</label>
                <ExpiryInput
                  id={expiresKey}
                  value={fields[expiresKey]}
                  onChange={(v) => set(expiresKey, v)}
                  problem={problem}
                  showProblem={Boolean(touched[kind])}
                  onBlur={() => setTouched((t) => ({ ...t, [kind]: true }))}
                  maxYears={EXPIRY_LIMITS[kind].maxYears}
                />
              </div>
            </div>
            <FileField
              id={fileKey}
              label={`${KIND} copy`}
              required
              kind={kind}
              value={files[fileKey]}
              onChange={setFile(fileKey)}
              accept={ACCEPT}
              maxBytes={MAX_FILE_BYTES}
              hint="PDF, JPG, PNG or WebP, up to 4MB."
              error={fileErrors[fileKey]}
            />
          </section>
        );
      })}

      <PaymentSection
        method={fields.autoDebitMethod}
        onMethod={(v) => set("autoDebitMethod", v)}
        net30={fields.net30}
        onNet30={(v) => set("net30", v)}
        company={fields.company}
        agreementUrl={agreementUrl}
      />

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="sendCopy" checked={fields.sendCopy} onChange={(e) => set("sendCopy", e.target.checked)} /> Email me a copy of this request
      </label>
      {state?.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
          {state.existingAccount && (
            <>
              {" "}
              <Link href="/login" className="font-medium underline">Sign in</Link>, or{" "}
              <Link href="/forgot-password" className="font-medium underline">reset your password</Link> if you&apos;ve forgotten it.
            </>
          )}
        </p>
      )}
      <button className="btn w-full" disabled={pending}>{pending ? "Sending…" : "Send request"}</button>
    </form>
    </>
  );
}

/**
 * Payment: the method kept on file for auto-debit, an optional Net 30 request (signing the
 * Net 30 agreement), and the auto-debit agreement every dealer gives. The server checks all
 * of it again (requestAccess in ../actions.ts).
 */
function PaymentSection({
  method,
  onMethod,
  net30,
  onNet30,
  company,
  agreementUrl,
}: {
  method: string;
  onMethod: (v: string) => void;
  net30: boolean;
  onNet30: (v: boolean) => void;
  company: string;
  agreementUrl: string | null;
}) {
  const today = useToday();
  const business = company.trim() || "my business";
  return (
    <section className="space-y-3 border-t border-line pt-4">
      <div>
        <h2 className="text-sm font-semibold">Payment</h2>
        <p className="text-xs text-muted">Every account keeps a payment method on file for auto-debit, including accounts on Net 30.</p>
      </div>
      <div>
        <label className="label" htmlFor="autoDebitMethod">Payment method on file</label>
        <select className="input" id="autoDebitMethod" name="autoDebitMethod" required value={method} onChange={(e) => onMethod(e.target.value)}>
          <option value="">Choose…</option>
          {Object.entries(AUTO_DEBIT_METHODS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>

      <label className="flex items-start gap-2 rounded-md border border-line p-3 text-sm">
        <input type="checkbox" name="net30" className="mt-1" checked={net30} onChange={(e) => onNet30(e.target.checked)} />
        <span>
          <span className="font-medium">Request Net 30 payment terms</span>
          <span className="block text-xs text-muted">Subject to approval. You&apos;ll need to sign our Net 30 payment agreement below.</span>
        </span>
      </label>

      {net30 && (
        <div className="animate-fade-up space-y-3 rounded-md bg-panel p-3 text-sm">
          <h3 className="font-medium">Net {NET30_DAYS} payment agreement</h3>
          <p>
            Net {NET30_DAYS} payment is due <strong>per shipment</strong>. {NET30_DEBIT_TERMS}
          </p>
          {agreementUrl && (
            <>
              <iframe src={agreementUrl} title={`Net ${NET30_DAYS} payment agreement`} className="h-96 w-full rounded border border-line bg-surface" />
              <a href={agreementUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
                <span className="icon-[lucide--file-text] h-4 w-4" aria-hidden="true" /> Open the agreement (PDF)
              </a>
            </>
          )}
          <label className="flex items-start gap-2">
            <input type="checkbox" name="net30Agree" required className="mt-1" />
            <span>I have read and agree to the Net {NET30_DAYS} payment agreement on behalf of {business}.</span>
          </label>
          <div>
            <label className="label" htmlFor="net30Signature">Signature (type your full name)</label>
            <input className="input font-serif italic" id="net30Signature" name="net30Signature" required minLength={2} maxLength={100} autoComplete="off" />
            <p className="mt-1 text-xs text-muted">
              Typing your name and sending this request signs the agreement electronically{today ? `, dated ${new Date(`${today}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}` : ""}.
            </p>
          </div>
        </div>
      )}

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="autoDebitAgree" required className="mt-1" />
        <span>
          {net30 ? "Until my Net 30 request is approved, or if it's declined, I agree" : "I agree"} to have my payment method on file auto-debited on the ship date of each shipment. When an order ships in more than one shipment, each shipment is debited on its own ship date for that shipment&apos;s items only.
        </span>
      </label>
    </section>
  );
}

const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Today on the visitor's own calendar. Null while rendering on the server, whose clock is UTC. */
const useToday = () => useSyncExternalStore(noopSubscribe, () => isoLocal(new Date()), () => null);
const noopSubscribe = () => () => {};

/**
 * A date field for an expiry date. Checked as it's typed: a date before today is cleared
 * straight away (the calendar greys those days out too), and an unreal or too-distant date
 * is explained under the field and blocks submitting.
 */
function ExpiryInput({
  id,
  value,
  onChange,
  problem,
  showProblem,
  onBlur,
  maxYears,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  problem: string | null;
  showProblem: boolean;
  onBlur: () => void;
  maxYears: number;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const today = useToday();
  const [rejected, setRejected] = useState<string | null>(null);
  useEffect(() => {
    ref.current?.setCustomValidity(problem ?? "");
  }, [problem]);

  const max = today ? (() => {
    const d = new Date(`${today}T12:00:00`);
    d.setFullYear(d.getFullYear() + maxYears);
    return isoLocal(d);
  })() : undefined;
  // Browsers report each keystroke of the year ("0002", "0020", "0202"...), so a date only
  // counts as entered once its year has 4 real digits.
  const complete = (v: string) => /^[1-9]\d{3}-\d{2}-\d{2}$/.test(v);
  const pretty = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

  const message = rejected ?? ((showProblem || complete(value)) && problem ? problem : null);
  return (
    <>
      <input
        ref={ref}
        className={`input ${message ? "border-red-400" : ""}`}
        id={id}
        name={id}
        type="date"
        required
        // min/max grey out past and far-off days in the calendar, and stop 5- or 6-digit years.
        min={today ?? undefined}
        max={max}
        value={value}
        onChange={(e) => {
          const v = e.target.value;
          if (today && complete(v) && v < today) {
            setRejected(`The expiry date can't be before today (${pretty(today)}).`);
            onChange("");
            return;
          }
          setRejected(null);
          onChange(v);
        }}
        onBlur={onBlur}
        onInvalid={onBlur}
        aria-invalid={Boolean(message)}
      />
      {message && <p role="alert" className="mt-1 text-xs text-red-700">{message}</p>}
    </>
  );
}
