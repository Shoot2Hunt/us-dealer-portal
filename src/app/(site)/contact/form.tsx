"use client";

import { useActionState, useState } from "react";
import { Captcha } from "@/components/captcha";
import { CONTACT_TOPICS } from "@/lib/contact";
import { sendContactMessage } from "./actions";
import { emailProblem } from "@/lib/email-address";
import { FieldError } from "@/components/field-error";
import { PhoneInput } from "@/components/phone-input";

type Prefill = { name?: string; email?: string; company?: string; phone?: string };

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
/** Fields whose errors this form shows. PhoneInput shows its own. */
const FIELDS = ["name", "email", "topic", "message"];

/** What's wrong with a field, or "" when it's fine. Same rules as the server (actions.ts). */
function problemWith(el: Control): string {
  const value = el.value.trim();
  switch (el.name) {
    case "name":
      return value.length < 2 ? "Enter your name (at least 2 characters)." : "";
    case "email":
      return emailProblem(value) ?? "";
    case "topic":
      return value ? "" : "Choose a topic.";
    case "message":
      if (!value) return "Enter a message.";
      return value.length < 10 ? `Tell us a little more: at least 10 characters (you have ${value.length}).` : "";
    default:
      return "";
  }
}

export function ContactForm({ stamp, prefill, captchaKey }: { stamp: string; prefill: Prefill; captchaKey: string | null }) {
  const [state, action, pending] = useActionState(sendContactMessage, undefined);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // The server response whose field error went away because the field was edited since.
  const [answered, setAnswered] = useState<typeof state>(undefined);

  const serverField = state?.error && state.field && FIELDS.includes(state.field) ? state.field : null;
  const errorFor = (name: string) => errors[name] || (serverField === name && answered !== state ? state?.error : undefined);
  const errorProps = (name: string) => ({ "aria-invalid": Boolean(errorFor(name)), "aria-describedby": errorFor(name) ? `${name}-error` : undefined });

  /** The browser found a bad field on submit: show our box instead of its popup. */
  const onInvalid = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.target as Control;
    // Stopping the popup also stops the browser from focusing the first bad field.
    if (e.currentTarget.querySelector("input:invalid, select:invalid, textarea:invalid") === el) el.focus();
    if (FIELDS.includes(el.name)) setErrors((cur) => ({ ...cur, [el.name]: problemWith(el) || el.validationMessage }));
  };

  /** Keep the browser's validity in step with our rules, and an error that's showing up to date. */
  const onInput = (e: React.FormEvent<HTMLFormElement>) => {
    const el = e.target as Control;
    if (!FIELDS.includes(el.name)) return;
    const problem = problemWith(el);
    el.setCustomValidity(problem);
    if (errorFor(el.name)) setErrors((cur) => ({ ...cur, [el.name]: problem }));
    if (serverField === el.name) setAnswered(state);
  };

  if (state?.ok) {
    return (
      <div className="flex animate-fade-up flex-col items-center gap-3 py-10 text-center">
        <span className="flex h-16 w-16 animate-pop-in items-center justify-center rounded-full bg-green-100 text-green-700">
          <span className="icon-[lucide--send] h-8 w-8" aria-hidden="true" />
        </span>
        <h2 className="text-xl font-semibold">Message sent</h2>
        <p className="max-w-sm text-sm text-muted">Thanks for reaching out. We&apos;ll reply to the email address you gave us as soon as we can.</p>
      </div>
    );
  }

  return (
    <form action={action} onInvalidCapture={onInvalid} onInput={onInput} className="space-y-4">
      <Captcha siteKey={captchaKey} action="contact" />
      <input type="hidden" name="stamp" value={stamp} />
      {/* Honeypot for bots: hidden from people and screen readers. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="name">Name</label>
          <input className="input" id="name" name="name" required minLength={2} maxLength={100} autoComplete="name" defaultValue={prefill.name} {...errorProps("name")} />
          <FieldError id="name-error">{errorFor("name")}</FieldError>
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" required maxLength={200} autoComplete="email" defaultValue={prefill.email} {...errorProps("email")} />
          <FieldError id="email-error">{errorFor("email")}</FieldError>
        </div>
        <div>
          <label className="label" htmlFor="company">Company <span className="font-normal text-muted">(optional)</span></label>
          <input className="input" id="company" name="company" maxLength={120} autoComplete="organization" defaultValue={prefill.company} />
        </div>
        <div>
          <label className="label" htmlFor="phone">Phone <span className="font-normal text-muted">(optional)</span></label>
          <PhoneInput id="phone" name="phone" defaultValue={prefill.phone} />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="topic">What is this about?</label>
        <select className="input" id="topic" name="topic" required defaultValue="general" {...errorProps("topic")}>
          {CONTACT_TOPICS.map((t) => (
            <option key={t.value} value={t.value}>{t.title}</option>
          ))}
        </select>
        <FieldError id="topic-error">{errorFor("topic")}</FieldError>
      </div>
      <div>
        <label className="label" htmlFor="message">Message</label>
        <textarea className="input min-h-36" id="message" name="message" required minLength={10} maxLength={5000} rows={6} {...errorProps("message")} />
        <FieldError id="message-error">{errorFor("message")}</FieldError>
      </div>

      {state?.error && !serverField && (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          <span className="icon-[lucide--circle-alert] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {state.error}
        </p>
      )}
      <button className="btn-accent w-full py-2.5 sm:w-auto" disabled={pending}>
        {pending ? (
          <>
            <span className="icon-[lucide--loader-circle] h-4 w-4 animate-spin" aria-hidden="true" /> Sending…
          </>
        ) : (
          <>
            <span className="icon-[lucide--send] h-4 w-4" aria-hidden="true" /> Send message
          </>
        )}
      </button>
    </form>
  );
}
