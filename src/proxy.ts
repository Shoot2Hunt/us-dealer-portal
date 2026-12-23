import { NextResponse, type NextRequest } from "next/server";
import { isIdle, readSession, SESSION_COOKIE, SESSION_COOKIE_OPTIONS, signSession, type SessionPayload } from "@/lib/auth/token";

/** Everything is behind sign-in except these. */
const PUBLIC = [
  "/login", "/request-access", "/forgot-password", "/set-password", "/confirm-email", "/legal", "/contact", "/studio",
  // The Net 30 agreement PDF (public/agreements), shown on the signed-out request-access form.
  "/agreements",
  "/api/webhooks", "/api/cron", "/api/revalidate", "/api/track",
  // FFL/SOT copies from the (signed-out) request-access form. Rate-limited per network.
  "/api/license-upload",
  // Checks the portal session itself and answers 401/403, so Studio can show a sign-in hint.
  "/api/admin/stats",
];

/** Server-to-server endpoints with their own signature/secret checks (no browser Origin). */
const SIGNED_API = ["/api/webhooks", "/api/cron", "/api/revalidate"];

/**
 * CSRF defense in depth (on top of SameSite=Lax cookies and Next's own Server Action
 * origin check): browsers always label cross-site requests, so refuse any state-changing
 * API call another website tries to make on a visitor's behalf.
 */
function crossSiteWrite(req: NextRequest): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return false;
  if (req.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false; // not a browser (or a very old one); cookies alone can't be forged
  try {
    return new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return true;
  }
}

/** How often the proxy re-issues the cookie to record activity (no need on every request). */
const ACTIVITY_REFRESH_MS = 15_000;

/**
 * Inactivity timeout (IDLE_MINUTES in src/lib/auth/token.ts): page loads, navigations and form
 * posts move the session's "last seen" forward. Background GETs to /api (the inventory poll,
 * cart prices) don't, so a tab left open doesn't keep someone signed in forever.
 */
async function recordActivity(req: NextRequest, res: NextResponse, session: SessionPayload | null) {
  if (!session || isIdle(session)) return res;
  if (req.nextUrl.pathname.startsWith("/api/") && req.method === "GET") return res;
  const now = Date.now();
  if (now - (session.seen ?? 0) < ACTIVITY_REFRESH_MS) return res;
  const maxAge = Math.floor((session.exp ?? 0) - now / 1000);
  if (maxAge <= 0) return res;
  res.cookies.set(SESSION_COOKIE, await signSession({ ...session, seen: now }), { ...SESSION_COOKIE_OPTIONS, maxAge });
  return res;
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/") && !SIGNED_API.some((p) => pathname.startsWith(p)) && crossSiteWrite(req)) {
    return NextResponse.json({ error: "cross-site request blocked" }, { status: 403 });
  }
  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  const session = cookie ? await readSession(cookie, { allowIdle: true }) : null;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return recordActivity(req, NextResponse.next(), session);

  if (!session || isIdle(session)) {
    const idle = !!session;
    const res = pathname.startsWith("/api/")
      ? NextResponse.json({ error: idle ? "signed out after inactivity" : "unauthorized" }, { status: 401 })
      : (() => {
          const url = new URL("/login", req.url);
          if (pathname !== "/") url.searchParams.set("next", pathname);
          if (idle) url.searchParams.set("reason", "idle");
          return NextResponse.redirect(url);
        })();
    if (idle) res.cookies.delete(SESSION_COOKIE);
    return res;
  }
  if (pathname.startsWith("/admin") && session.role === "dealer") {
    return NextResponse.redirect(new URL("/inventory", req.url));
  }
  return recordActivity(req, NextResponse.next(), session);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
