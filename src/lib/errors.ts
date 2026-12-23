import "server-only";
import { randomBytes } from "node:crypto";
import { after } from "next/server";
import { db, errorLog } from "@/lib/db";

/**
 * Log an unexpected server error with a short reference code. Show the code to
 * the user ("Reference: 7KQ2-M9XD") so support can find the matching entry in
 * Admin → Settings → Error log (also in the server logs: Vercel → Logs, search for the code).
 */
export function reportError(scope: string, err: unknown, extra?: Record<string, unknown>): string {
  const ref = randomBytes(4).toString("hex").toUpperCase().replace(/^(.{4})/, "$1-");
  const detail = err instanceof Error ? { message: err.message, stack: err.stack } : { value: String(err) };
  console.error(`[error] ${scope} ref=${ref}`, JSON.stringify({ ...detail, ...extra }));
  const write = storeError({ ref, scope, message: errorMessage(err), stack: err instanceof Error ? err.stack : undefined, details: extra });
  // Started now; after() keeps the function alive until the write is done. Outside a request
  // (scripts, tests) after() throws, and the write just runs on its own.
  try {
    after(() => write);
  } catch {}
  return ref;
}

/** Save an error to the error_log table. Never throws: logging must not cause new failures. */
export async function storeError(e: { ref?: string; scope: string; message: string; stack?: string; details?: Record<string, unknown> }) {
  try {
    await db()
      .insert(errorLog)
      .values({
        ref: e.ref?.slice(0, 64) ?? null,
        scope: e.scope.slice(0, 200),
        message: e.message.slice(0, 2000) || "(no message)",
        stack: e.stack?.slice(0, 8000) ?? null,
        details: e.details && Object.keys(e.details).length ? e.details : null,
      });
  } catch (err) {
    // Not reportError: that would try the database again.
    console.error("[error log] couldn't store an error", err);
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
