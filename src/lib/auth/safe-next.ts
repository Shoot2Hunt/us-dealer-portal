/**
 * Where to go after sign-in (?next=). Only same-site paths, so a crafted link can't send people
 * to another site. Rejects backslashes and control characters too: browsers drop tabs/newlines,
 * so "/\t/evil.com" would otherwise turn into "//evil.com". Returns "" when it isn't safe.
 *
 * Plain function with no server imports: used by the login page and the sign-in action.
 */
export function safeNext(next: string): string {
  const unsafeChar = [...next].some((c) => c === "\\" || c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  if (!next.startsWith("/") || next.startsWith("//") || unsafeChar || next.length > 500) return "";
  try {
    const u = new URL(next, "https://portal.invalid");
    return u.origin === "https://portal.invalid" ? u.pathname + u.search + u.hash : "";
  } catch {
    return "";
  }
}
