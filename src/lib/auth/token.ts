import { jwtVerify, SignJWT } from "jose";
import type { Role } from "./roles";

/** Shared by the proxy (edge) and server code, so it uses only Web APIs. */
export const SESSION_COOKIE = "dp_session";
export const SESSION_DAYS = 7;
/** Signed out after this long with no activity (clicks, typing, page loads). */
export const IDLE_MINUTES = 30;
export const IDLE_MS = IDLE_MINUTES * 60_000;
/** "Remember me" at sign-in: the session lasts this long and skips the inactivity timeout. */
export const REMEMBER_DAYS = 90;

/** Cookie options for the session, shared by server code and the proxy (which refreshes it). */
export const SESSION_COOKIE_OPTIONS = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" } as const;

/** Set after a correct password when the account has two-step verification on. */
export const TWO_FACTOR_COOKIE = "dp_2fa";
export const TWO_FACTOR_MINUTES = 10;

export type SessionPayload = {
  sub: string;
  role: Role;
  /** users.sessionVersion when issued. Bumping it signs the user out everywhere. */
  v?: number;
  /** Last activity, in ms since epoch. The proxy moves it forward; too old = signed out. */
  seen?: number;
  /** Absolute expiry (seconds since epoch). Refreshing `seen` never extends it. */
  exp?: number;
  /** "Remember me" was ticked: REMEMBER_DAYS long, and no inactivity timeout. */
  rm?: boolean;
};

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return new TextEncoder().encode(secret);
}

/**
 * `days` comes from Sanity → Security. Pass `payload.exp` to keep an existing session's
 * expiry (the proxy does this when it records activity).
 */
export async function signSession(payload: SessionPayload, days = SESSION_DAYS): Promise<string> {
  return new SignJWT({ role: payload.role, v: payload.v ?? 0, seen: payload.seen ?? Date.now(), ...(payload.rm ? { rm: true } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(payload.exp ?? `${days}d`)
    .sign(key());
}

export const isIdle = (s: SessionPayload, now = Date.now()) => !s.rm && now - (s.seen ?? 0) > IDLE_MS;

/**
 * The session in a valid cookie, or null. Sessions idle for over IDLE_MINUTES count as signed
 * out, unless `allowIdle` (the proxy uses it to tell "timed out" from "never signed in").
 */
export async function readSession(token: string | undefined, { allowIdle = false } = {}): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    // A two-step ticket is not a session.
    if (!payload.sub || payload.purpose) return null;
    const session: SessionPayload = {
      sub: payload.sub,
      role: payload.role as SessionPayload["role"],
      v: typeof payload.v === "number" ? payload.v : 0,
      // Sessions from before the idle timeout count as active from when they were issued.
      seen: typeof payload.seen === "number" ? payload.seen : (payload.iat ?? 0) * 1000,
      exp: payload.exp,
      rm: payload.rm === true,
    };
    return !allowIdle && isIdle(session) ? null : session;
  } catch {
    return null;
  }
}

export type TwoFactorTicket = { sub: string; v: number; next: string; rm?: boolean };

export async function signTwoFactorTicket(t: TwoFactorTicket): Promise<string> {
  return new SignJWT({ purpose: "2fa", v: t.v, next: t.next, rm: !!t.rm })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(t.sub)
    .setIssuedAt()
    .setExpirationTime(`${TWO_FACTOR_MINUTES}m`)
    .sign(key());
}

export async function readTwoFactorTicket(token: string | undefined): Promise<TwoFactorTicket | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (!payload.sub || payload.purpose !== "2fa") return null;
    return { sub: payload.sub, v: Number(payload.v ?? 0), next: typeof payload.next === "string" ? payload.next : "", rm: payload.rm === true };
  } catch {
    return null;
  }
}
