import { CONTACT_TOPICS } from "@/lib/contact";

/** Answers to contact messages: what the reply box and the server both need. */
export const REPLY_LIMITS = { subject: 150, message: 10_000 } as const;

export type ThreadReply = {
  id: string;
  at: string;
  by: string;
  subject: string;
  text: string;
  /** "received": they wrote it. "logged": written down but not sent, because no email provider is set up (development). */
  status: "sent" | "failed" | "logged" | "received";
  /** Names of files that came with it, which aren't kept. */
  attachments?: string[];
  /** An out-of-office or other automatic answer. */
  auto?: boolean;
};

/** The newest answer from outside, for the pop-up in Messages. */
export type LatestReply = { id: number; messageId: string; name: string; text: string };

export type ReplyInput = { subject: string; message: string; resolve: boolean };

export function replySubject(topic: unknown): string {
  const t = CONTACT_TOPICS.find((x) => x.value === topic);
  return t && t.value !== "other" && t.value !== "general" ? `Re: Your message (${t.title})` : "Re: Your message";
}

/** The reply as it will be sent, and what's wrong with each field, if anything. */
export function checkReply(input: { subject?: unknown; message?: unknown; resolve?: unknown }): { value: ReplyInput; errors: Record<string, string> } {
  const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "");
  const value = { subject: text(input.subject), message: text(input.message), resolve: input.resolve === true };
  const errors: Record<string, string> = {};
  if (!value.subject) errors.subject = "Add a subject.";
  else if (value.subject.length > REPLY_LIMITS.subject) errors.subject = `Keep the subject under ${REPLY_LIMITS.subject} characters.`;
  if (!value.message) errors.message = "Write a reply.";
  else if (value.message.length > REPLY_LIMITS.message) errors.message = `Keep the reply under ${REPLY_LIMITS.message.toLocaleString("en-US")} characters.`;
  return { value, errors };
}
