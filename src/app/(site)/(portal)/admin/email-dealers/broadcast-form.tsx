"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { BROADCAST_KINDS, type BroadcastKind } from "@/lib/broadcast-kinds";
import { emailDealers, type BroadcastState } from "./actions";

const KINDS = Object.entries(BROADCAST_KINDS) as [BroadcastKind, (typeof BROADCAST_KINDS)[BroadcastKind]][];

function Buttons({ count, kind, pending }: { count: number; kind: BroadcastKind; pending: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button name="test" value="1" className="btn-ghost" disabled={pending}>
        <span className="icon-[lucide--flask-conical] h-4 w-4" aria-hidden="true" /> Send me a test
      </button>
      <ConfirmButton
        className="btn-accent"
        disabled={pending || !count}
        confirm={{
          title: `Email ${count} dealer${count === 1 ? "" : "s"}?`,
          body: `This ${BROADCAST_KINDS[kind].label.toLowerCase()} goes out now and can't be taken back.`,
          confirmLabel: "Send it",
        }}
      >
        <span className="icon-[lucide--send] h-4 w-4" aria-hidden="true" /> {pending ? "Sending…" : `Send to ${count} dealer${count === 1 ? "" : "s"}`}
      </ConfirmButton>
    </div>
  );
}

export function BroadcastForm({ counts }: { counts: Record<BroadcastKind, number> }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState<BroadcastKind>("announcement");
  const [state, dispatch, pending] = useActionState(async (prev: BroadcastState, data: FormData) => {
    const result = await emailDealers(prev, data);
    // Only a real send clears the form. A test or an error keeps what was written.
    if (result?.ok && !data.get("test")) {
      formRef.current?.reset();
      setKind("announcement");
    }
    return result;
  }, undefined);

  // Not <form action>: React empties the form after every action, tests and errors included.
  function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    // The submitter carries test=1 when "Send me a test" was pressed.
    const data = new FormData(e.currentTarget, e.nativeEvent.submitter);
    startTransition(() => dispatch(data));
  }

  return (
    <form ref={formRef} onSubmit={submit} className="card space-y-5 text-sm">
      <fieldset className="space-y-2">
        <legend className="label">What is it?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {KINDS.map(([k, info]) => (
            <label key={k} className="flex cursor-pointer items-start gap-3 rounded-md border border-line p-3 has-checked:border-accent has-checked:bg-panel">
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="mt-1 accent-accent" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{info.label}</span>
                <span className="block text-xs text-muted">{info.hint}</span>
                <span className="mt-1 block text-xs text-muted">
                  Reaches <strong className="text-ink">{counts[k]}</strong> dealer{counts[k] === 1 ? "" : "s"}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-1">
        <label className="label" htmlFor="b-subject">Subject</label>
        <input id="b-subject" name="subject" required maxLength={150} className="input" />
      </div>
      <div className="grid gap-1">
        <label className="label" htmlFor="b-message">Message</label>
        <textarea id="b-message" name="message" required rows={10} maxLength={10000} className="input" placeholder="Plain text. Leave a blank line between paragraphs." />
        <p className="text-xs text-muted">Each dealer gets their own copy. A footer says why they got it and links to their notification settings.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
        <div className="grid gap-1">
          <label className="label" htmlFor="b-link-label">Button text (optional)</label>
          <input id="b-link-label" name="linkLabel" maxLength={60} placeholder="Learn more" className="input" />
        </div>
        <div className="grid gap-1">
          <label className="label" htmlFor="b-link-url">Button link (optional)</label>
          <input id="b-link-url" name="linkUrl" maxLength={500} placeholder="/inventory or https://…" className="input" />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div aria-live="polite">
          {state && <p className={state.ok ? "text-green-700" : "text-red-700"} role={state.ok ? "status" : "alert"}>{state.message}</p>}
        </div>
        <Buttons count={counts[kind]} kind={kind} pending={pending} />
      </div>
    </form>
  );
}
