"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FieldError } from "@/components/field-error";
import { showToast } from "@/components/toaster";
import { checkReply, REPLY_LIMITS, type ThreadReply } from "@/lib/contact-reply-shared";
import { api, json } from "../../_ui/api";
import { LocalDate } from "../../_ui/local-date";
import { Box } from "../../_ui/page-head";

/** The replies sent so far, and a box to write the next one. Sits inside the record's form, so nothing here submits it. */
export function ReplyBox({ id, to, subject: firstSubject, answersTo, replies }: { id: string; to: string; subject: string; /** The inbox their answers go to, or null when they come back to this page. */ answersTo?: string | null; replies: ThreadReply[] }) {
  const router = useRouter();
  const [subject, setSubject] = useState(firstSubject);
  const [message, setMessage] = useState("");
  const [resolve, setResolve] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const unsent = message.trim() !== "";

  useEffect(() => {
    if (!unsent) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsent]);

  async function send() {
    if (sending.current) return;
    const { value, errors: found } = checkReply({ subject, message, resolve });
    setErrors(found);
    setError(null);
    if (Object.keys(found).length) return;
    sending.current = true;
    setBusy(true);
    const r = await api<{ message: string }>(`/api/admin/messages/${encodeURIComponent(id)}/reply`, json("POST", value));
    sending.current = false;
    setBusy(false);
    // Shows the reply (or the failed try) above, and the new status.
    router.refresh();
    if (!r.ok) {
      setErrors(r.errors ?? {});
      // No answer at all: it may have gone out, so don't invite a second copy.
      return setError(r.status === undefined ? "The connection dropped, so we can't tell if this was sent. Reload the page and check the replies before sending it again." : r.error);
    }
    setMessage("");
    setSubject(firstSubject);
    setResolve(false);
    showToast(r.data.message);
  }

  return (
    <Box title="Reply">
      {replies.length > 0 && (
        <ol aria-label="Replies" className="space-y-3">
          {replies.map((r) => (
            <li key={r.id} className={`rounded border px-3 py-2.5 text-sm ${r.status === "received" ? "border-l-4 border-line border-l-accent bg-surface" : "border-line bg-panel sm:ml-8"}`}>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                <span className="font-medium text-fg">{r.by || "Admin"}</span>
                <LocalDate iso={r.at} time />
                {r.status === "received" && <span className="badge bg-accent-soft text-accent">{r.auto ? "Automatic reply" : "Their reply"}</span>}
                {(r.status === "failed" || r.status === "logged") && <span className="badge bg-red-100 text-red-800">Not sent</span>}
              </p>
              <p className="mt-1.5 font-medium">{r.subject}</p>
              <p className="mt-1 whitespace-pre-wrap break-words">{r.text}</p>
              {!!r.attachments?.length && <p className="mt-1.5 text-xs text-muted">Came with files that aren&apos;t kept here: {r.attachments.join(", ")}</p>}
            </li>
          ))}
        </ol>
      )}
      <p className="text-sm"><span className="text-muted">To:</span> <span className="break-all">{to}</span></p>
      <div>
        <label htmlFor="reply-subject" className="label is-required">Subject</label>
        <input
          id="reply-subject" className="input" maxLength={REPLY_LIMITS.subject} value={subject} disabled={busy}
          aria-invalid={!!errors.subject} aria-describedby={errors.subject ? "reply-subject-error" : undefined}
          onChange={(e) => (setSubject(e.target.value), setErrors((cur) => ({ ...cur, subject: "" })))}
          // Enter would save the status and notes instead.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
        <FieldError id="reply-subject-error">{errors.subject}</FieldError>
      </div>
      <div>
        <label htmlFor="reply-message" className="label is-required">Your reply</label>
        <textarea
          id="reply-message" className="input" rows={8} maxLength={REPLY_LIMITS.message} value={message} disabled={busy}
          aria-invalid={!!errors.message} aria-describedby={`reply-help${errors.message ? " reply-message-error" : ""}`}
          onChange={(e) => (setMessage(e.target.value), setErrors((cur) => ({ ...cur, message: "" })))}
        />
        <FieldError id="reply-message-error">{errors.message}</FieldError>
        <p id="reply-help" className="mt-1.5 text-xs text-muted">Their message is quoted below yours.{answersTo === null ? " If they answer, it shows up here." : answersTo && <> If they answer, it goes to {answersTo}, not to this page.</>}</p>
      </div>
      {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <button type="button" className="btn-accent" disabled={busy} onClick={send}>
          <span className="icon-[lucide--send] h-4 w-4" aria-hidden="true" /> {busy ? "Sending…" : "Send reply"}
        </button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-accent" checked={resolve} disabled={busy} onChange={(e) => setResolve(e.target.checked)} /> Mark as resolved
        </label>
      </div>
    </Box>
  );
}
