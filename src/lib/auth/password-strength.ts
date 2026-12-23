/**
 * Password strength, shared by the server's rules (password-policy.ts) and the meter shown while
 * typing a new password (components/password-strength.tsx), so they never disagree. No
 * server-only imports: this runs in the browser too.
 */

/** Most-used passwords from public breach lists (lower-cased), plus portal-specific guesses. */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  `123456789012 1234567890 12345678910 0123456789 1111111111 0000000000 1234512345 9876543210 1q2w3e4r5t
  qwertyuiop qwerty12345 qwerty123456 1qaz2wsx3edc asdfghjkl1 zxcvbnm123 password12 password123 password1234
  password12345 passw0rd123 p@ssword123 p@ssw0rd123 iloveyou12 iloveyou123 sunshine123 princess123 football123
  baseball123 basketball dragon1234 monkey1234 letmein123 welcome123 welcome1234 welcome2024 welcome2025 welcome2026
  abc1234567 abcdefghij abcd123456 trustno1234 superman123 batman1234 starwars12 whatever123 changeme123
  administrator admin12345 admin123456 adminadmin qwertyqwerty michael123 jennifer123 charlie123 jordan1234
  summer2024 summer2025 summer2026 winter2024 winter2025 winter2026 spring2025 autumn2025 spring2026 autumn2026
  password2024 password2025 password2026 dealer1234 dealer12345 dealerportal portal12345 firearms123 shooting123
  hunting123 suppressor ammunition 2ndamendment secondamendment remington12 winchester1 smithwesson glock19glock`
    .split(/\s+/)
    .filter(Boolean),
);

/** One character over and over, or counting digits. */
export const isSimplePattern = (pw: string) => /^(.)\1+$/.test(pw) || /^(0123456789|1234567890)+/.test(pw);

export type Strength = {
  /** 0 = won't be accepted, 1 weak, 2 fair, 3 good, 4 strong. */
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  /** What would make it stronger (or why it won't be accepted), most useful first. */
  tips: string[];
  /** The rules the server checks, each met or not. */
  rules: { label: string; ok: boolean }[];
};

const SEQUENCES = ["abcdefghijklmnopqrstuvwxyz", "qwertyuiopasdfghjklzxcvbnm", "01234567890"];

/** Characters that are part of a run like "abcd", "4321" or "qwer" (3 or more in a row). */
function runLength(pw: string): number {
  const lower = pw.toLowerCase();
  let inRuns = 0;
  for (const seq of SEQUENCES) {
    for (const s of [seq, [...seq].reverse().join("")]) {
      for (let i = 0; i + 3 <= s.length; i++) if (lower.includes(s.slice(i, i + 3))) inRuns += 1;
    }
  }
  return inRuns;
}

/**
 * A rough estimate, like the meters on most sign-up pages: length and the kinds of characters
 * used, minus repeats, keyboard runs and well-known passwords. Long passphrases score well.
 */
export function passwordStrength(pw: string, opts: { min: number; email?: string; blockCommon?: boolean }): Strength {
  const lower = pw.toLowerCase();
  const emailName = opts.email?.split("@")[0]?.toLowerCase();
  const common = opts.blockCommon !== false && (COMMON_PASSWORDS.has(lower) || isSimplePattern(pw));
  const hasEmail = Boolean(emailName && emailName.length >= 4 && lower.includes(emailName));
  const bytes = new TextEncoder().encode(pw).length;
  const rules = [
    { label: `At least ${opts.min} characters`, ok: pw.length >= opts.min },
    { label: "Not a common password", ok: pw.length > 0 && !common },
    { label: "Doesn't include your email", ok: pw.length > 0 && !hasEmail },
  ];

  const tips: string[] = [];
  if (pw.length < opts.min) tips.push(`Add ${opts.min - pw.length} more character${opts.min - pw.length === 1 ? "" : "s"}.`);
  if (common) tips.push("That's a well-known password. Try a short sentence or a few unrelated words.");
  if (hasEmail) tips.push("Leave your email address out of it.");
  if (bytes > 72) tips.push("Keep it to 72 characters or fewer.");
  if (pw !== pw.trim()) tips.push("Don't start or end with a space.");
  if (tips.length) return { score: 0, label: pw.length < opts.min ? "Too short" : "Not allowed", tips, rules };

  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9\s]/, /\s/].filter((r) => r.test(pw)).length;
  const pool = (/[a-z]/.test(pw) ? 26 : 0) + (/[A-Z]/.test(pw) ? 26 : 0) + (/\d/.test(pw) ? 10 : 0) + (/[^A-Za-z0-9]/.test(pw) ? 33 : 0);
  const unique = new Set(pw).size;
  // Bits of guesswork, discounted for repeated characters and keyboard runs.
  let bits = pw.length * Math.log2(Math.max(pool, 10)) * Math.min(1, unique / Math.max(6, pw.length * 0.6));
  bits -= runLength(pw) * 4;
  if (/\s/.test(pw.trim()) && pw.trim().split(/\s+/).length >= 3) bits += 10; // a passphrase

  if (pw.length < 14) tips.push("Longer is stronger: aim for 14+ characters, or three or four unrelated words.");
  if (kinds < 3) tips.push("Mix in capitals, numbers or symbols.");
  if (unique < pw.length / 2) tips.push("Avoid repeating the same characters.");
  if (runLength(pw) > 1) tips.push('Avoid runs like "abc", "123" or "qwerty".');

  const score = bits < 45 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  return { score, label: ["", "Weak", "Fair", "Good", "Strong"][score]!, tips: score === 4 ? [] : tips, rules };
}
