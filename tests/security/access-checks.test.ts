/**
 * Static scan: every server action and API route must check who is calling before doing
 * anything. Server actions and route handlers are public HTTP endpoints, whatever page their
 * button sits on, so a forgotten check is reachable by anyone who can send a request.
 *
 * A function counts as checked when it calls one of the guards below itself, or calls a
 * function in the same file that does. Endpoints that are meant to be open are listed in
 * PUBLIC with the reason; adding one there should be a deliberate, reviewed change.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const APP = join(ROOT, "src", "app");

/** Signed-in checks of any kind. */
const SIGNED_IN = /\b(requireCapability|requireAdmin|requireUser|requireSignedIn|getApiUser|getCurrentUser|getTwoFactorUser|authorize)\s*\(/;
/** Checks that also limit the caller to admins with the right capability. */
const ADMIN = /\b(requireCapability|requireAdmin|authorize)\s*\(|\bisAdmin\s*\(|\bcan\s*\(/;
/** Server-to-server endpoints: a shared secret or signature instead of a session. */
const SIGNED = /\b(isCronRequest|verifyWooSignature|verifyMailgunSignature)\s*\(|isValidSignature/;

/** Open on purpose. Key: path under src/app (forward slashes) → exported names that need no check. */
const PUBLIC: Record<string, { names: string[]; why: string }> = {
  "(site)/(auth)/actions.ts": {
    names: ["login", "logout", "requestAccess", "requestPasswordReset", "setPassword", "verifyLogin", "resendLoginCode"],
    why: "Signed-out pages (sign in, request access, password reset). Rate limits, captcha and tokens protect them.",
  },
  "(site)/(auth)/confirm-email/actions.ts": {
    names: ["confirmEmail"],
    why: "The link in the confirm-new-email message may be opened signed out: the emailed token (hashed, 24-hour) is the proof. Rate-limited.",
  },
  "(site)/contact/actions.ts": { names: ["*"], why: "Public contact form (rate-limited, captcha)." },
  "api/license-upload/route.ts": { names: ["POST"], why: "FFL/SOT copies from the signed-out request-access form (rate-limited)." },
  "api/track/route.ts": { names: ["POST"], why: "Page-view analytics; reads the session only to tag the view." },
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Top-level functions in a file: name → body, and which of them are exported. */
function functions(src: string) {
  const all = new Map<string, string>();
  const exported = new Set<string>();
  const decl = /^(export\s+)?(?:async\s+)?function\s+(\w+)|^(export\s+)?const\s+(\w+)\s*=\s*(?:cache\()?\s*async\b/gm;
  for (const m of src.matchAll(decl)) {
    const name = m[2] ?? m[4];
    const start = m.index!;
    // Top-level functions end at a closing brace in column 0.
    const end = src.indexOf("\n}", start);
    all.set(name, src.slice(start, end < 0 ? undefined : end + 2));
    if (m[1] || m[3]) exported.add(name);
  }
  return { all, exported };
}

/** Exported names whose body (or a same-file function it calls) doesn't match `guard`. */
function unguarded(src: string, guard: RegExp, onlyNames?: (n: string) => boolean): string[] {
  const { all, exported } = functions(src);
  const ok = new Set([...all].filter(([, body]) => guard.test(body)).map(([n]) => n));
  for (let changed = true; changed; ) {
    changed = false;
    for (const [name, body] of all) {
      if (ok.has(name)) continue;
      if ([...ok].some((g) => new RegExp(`\\b${g}\\s*\\(`).test(body.slice(body.indexOf("{"))))) {
        ok.add(name);
        changed = true;
      }
    }
  }
  return [...exported].filter((n) => (onlyNames ? onlyNames(n) : true) && !ok.has(n));
}

const files = walk(APP).map((p) => ({ path: p, rel: relative(APP, p).split(sep).join("/"), src: readFileSync(p, "utf8") }));
const allowed = (rel: string, name: string) => PUBLIC[rel]?.names.includes("*") || PUBLIC[rel]?.names.includes(name);

describe("server actions check the caller", () => {
  const actionFiles = files.filter((f) => /^\s*["']use server["']/.test(f.src));

  it("finds the action files", () => {
    assert.ok(actionFiles.length >= 5, `found only ${actionFiles.length}`);
  });

  for (const f of actionFiles) {
    const isAdmin = f.rel.includes("/admin/");
    it(`${f.rel}: every action ${isAdmin ? "requires an admin capability" : "requires sign-in"}`, () => {
      const missing = unguarded(f.src, isAdmin ? ADMIN : SIGNED_IN).filter((n) => !allowed(f.rel, n));
      assert.deepEqual(missing, [], `No ${isAdmin ? "requireCapability/requireAdmin" : "sign-in"} check in: ${missing.join(", ")}`);
    });
  }
});

describe("API routes check the caller", () => {
  const METHOD = (n: string) => /^(GET|POST|PUT|PATCH|DELETE)$/.test(n);
  const routes = files.filter((f) => f.rel.startsWith("api/") && f.rel.endsWith("/route.ts"));

  it("finds the routes", () => {
    assert.ok(routes.length >= 10, `found only ${routes.length}`);
  });

  for (const f of routes) {
    const kind = f.rel.startsWith("api/admin/") ? "admin" : /^api\/(cron|webhooks|revalidate)\//.test(f.rel) ? "signed" : "user";
    it(`${f.rel}: every handler is ${kind === "admin" ? "admin-only" : kind === "signed" ? "signature/secret-checked" : "signed-in only"}`, () => {
      const guard = kind === "admin" ? ADMIN : kind === "signed" ? SIGNED : new RegExp(`${SIGNED_IN.source}|${SIGNED.source}`);
      const missing = unguarded(f.src, guard, METHOD).filter((n) => !allowed(f.rel, n));
      assert.deepEqual(missing, [], `No check in: ${missing.join(", ")}`);
      // Admin routes must also sign the caller in (isAdmin/can on a user that came from somewhere).
      if (kind === "admin") assert.match(f.src, SIGNED_IN, "admin route never loads the signed-in user");
    });
  }

  it("every PUBLIC entry still exists (remove stale ones)", () => {
    for (const rel of Object.keys(PUBLIC)) assert.ok(files.some((f) => f.rel === rel), rel);
  });
});
