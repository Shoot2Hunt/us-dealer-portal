import { NextResponse, type NextRequest } from "next/server";
import { getApiUser, isAdmin } from "@/lib/auth/session";
import { getStats, statsRange } from "@/lib/stats";
import type { Stats } from "@/lib/stats-shared";

export type StatsResponse = Stats;

/**
 * Numbers for Studio → Statistics (Admin → Analytics reads them directly). Admins only: Studio
 * runs on this same site, so the portal session cookie comes along with the request.
 */
export async function GET(req: NextRequest) {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ error: "signin" }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json(await getStats(user, statsRange(req.nextUrl.searchParams.get("days"))), { headers: { "Cache-Control": "no-store" } });
}
