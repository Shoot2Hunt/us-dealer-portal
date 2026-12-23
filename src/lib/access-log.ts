import "server-only";
import { headers } from "next/headers";
import { accessLog, db } from "@/lib/db";
import { reportError } from "@/lib/errors";

export type AccessEvent = "sign_in" | "sign_in_failed" | "locked_out" | "two_factor_failed" | "sign_out";

/**
 * Record sign-in activity for Admin → Settings → Access log. Never throws: a failed write is
 * reported, but must not block anyone from signing in or out.
 */
export async function logAccess(event: AccessEvent, who: { userId?: string | null; email?: string | null }) {
  try {
    const h = await headers();
    await db()
      .insert(accessLog)
      .values({
        event,
        userId: who.userId ?? null,
        email: who.email?.slice(0, 254) ?? null,
        ip: (h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null)?.slice(0, 64) ?? null,
        userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
      });
  } catch (err) {
    reportError("access log", err, { event });
  }
}
