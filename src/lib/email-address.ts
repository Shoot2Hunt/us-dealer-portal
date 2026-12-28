import { z } from "zod";
import { TLDS } from "./tlds";

/**
 * Email addresses someone gives us (contact, access requests, new accounts, billing…), checked the
 * same way in the browser and on the server. Besides the format, the ending has to be a real one:
 * "me@shop.comfdsa" is well formed, but no mail can ever reach it.
 * Sign-in and password reset don't use this: they only look up an address that's already saved.
 */

const MAX_LENGTH = 200;
const endings = new Set(TLDS.split(" "));

/** What's wrong with an email address, or null when it's fine. */
export function emailProblem(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!email) return "Enter your email address.";
  if (email.length > MAX_LENGTH) return "That email address is too long.";
  if (!z.email().safeParse(email).success) return "Enter a valid email address, like name@example.com.";
  const ending = email.slice(email.lastIndexOf(".") + 1);
  if (!endings.has(ending)) return `Check the end of that email address: ".${ending.length > 24 ? `${ending.slice(0, 24)}…` : ending}" isn't a real ending.`;
  return null;
}

/** For zod schemas: a trimmed, lower-case, valid email address. */
export const emailField = z
  .string("Enter your email address.")
  .trim()
  .toLowerCase()
  .superRefine((value, ctx) => {
    const problem = emailProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });
