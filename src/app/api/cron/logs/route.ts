import { NextResponse, type NextRequest } from "next/server";
import { lt, sql } from "drizzle-orm";
import { accessLog, db, errorLog } from "@/lib/db";
import { isCronRequest } from "@/lib/cron";

/** Daily: drops error log entries older than 90 days and access log entries older than 180. */
export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const errors = await db().delete(errorLog).where(lt(errorLog.createdAt, sql`now() - interval '90 days'`)).returning({ id: errorLog.id });
  const access = await db().delete(accessLog).where(lt(accessLog.createdAt, sql`now() - interval '180 days'`)).returning({ id: accessLog.id });
  return NextResponse.json({ errors: errors.length, access: access.length });
}
