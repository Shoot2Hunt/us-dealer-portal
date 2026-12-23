import "server-only";
import { getSecuritySettings } from "@/lib/portal-data";
import { MIN_PASSWORD_LENGTH } from "./session";
import { COMMON_PASSWORDS as COMMON, isSimplePattern } from "./password-strength";

/** An error message, or null when the password meets the policy set in Sanity → Security. */
export async function passwordProblem(password: string, context: { email?: string; name?: string } = {}): Promise<string | null> {
  const policy = await getSecuritySettings();
  const min = Math.max(MIN_PASSWORD_LENGTH, policy.passwordMinLength);
  if (password.length < min) return `Use at least ${min} characters.`;
  // bcrypt only uses the first 72 bytes and silently ignores the rest, so longer passwords
  // would give a false sense of strength. (Accented letters and emoji take 2–4 bytes.)
  if (Buffer.byteLength(password, "utf8") > 72) return "Use 72 characters or fewer (a little less if you use accented letters or emoji).";
  if (password.trim() !== password) return "Passwords can't start or end with a space.";
  if (policy.blockCommonPasswords) {
    const lower = password.toLowerCase();
    const emailName = context.email?.split("@")[0]?.toLowerCase();
    if (COMMON.has(lower) || isSimplePattern(password)) {
      return "That password is too common. Try a short sentence or a few unrelated words.";
    }
    if ((emailName && emailName.length >= 4 && lower.includes(emailName)) || (context.email && lower === context.email.toLowerCase())) {
      return "Don't use your email address in your password.";
    }
  }
  return null;
}
