import "server-only";
import { NextResponse } from "next/server";
import { getApiUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import type { User } from "@/lib/db";
import { reportError } from "@/lib/errors";
import { getCollection, type CollectionDef } from "./defs";
import { SAVE_MODES, type SaveMode } from "./save-mode";
import type { SaveResult } from "./server";

/**
 * Shared checks for /api/admin/data: the portal session (Studio runs on this site, so its
 * cookie comes along), a known collection, and the capability it needs (content.edit, or
 * settings.manage for payment, security and site settings). Cross-site
 * writes are already refused by src/proxy.ts.
 */
export async function authorize(collection: string): Promise<{ user: User; def: CollectionDef } | NextResponse> {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ error: "signin" }, { status: 401 });
  const def = getCollection(collection);
  if (!def) return NextResponse.json({ error: "unknown collection" }, { status: 404 });
  if (!can(user, def.capability ?? "content.edit")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return { user, def };
}

export function respond(r: SaveResult) {
  return r.ok ? NextResponse.json({ id: r.id, record: r.record, warning: r.warning }) : NextResponse.json({ error: r.error, errors: r.errors }, { status: r.status });
}

/** The JSON body as { values, baseUpdatedAt, mode }, or null when it isn't an object. */
export async function readBody(req: Request): Promise<{ values: Record<string, unknown>; baseUpdatedAt?: string; mode?: SaveMode } | null> {
  const body = (await req.json().catch(() => null)) as { values?: unknown; baseUpdatedAt?: unknown; mode?: unknown } | null;
  if (!body || typeof body.values !== "object" || body.values === null || Array.isArray(body.values)) return null;
  return { values: body.values as Record<string, unknown>, baseUpdatedAt: typeof body.baseUpdatedAt === "string" ? body.baseUpdatedAt : undefined, mode: SAVE_MODES.find((m) => m === body.mode) };
}

export const badBody = () => NextResponse.json({ error: "Send { values: {...} }" }, { status: 400 });

export async function guard(scope: string, fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (err) {
    const ref = reportError(scope, err);
    return NextResponse.json({ error: `Something went wrong saving this (ref ${ref}). Try again in a moment.` }, { status: 500 });
  }
}
