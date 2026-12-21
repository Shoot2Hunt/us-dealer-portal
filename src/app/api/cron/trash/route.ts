import { NextResponse, type NextRequest } from "next/server";
import { isCronRequest } from "@/lib/cron";
import { purgeExpiredTrash } from "@/lib/trash";

/** Daily: removes Studio trash items older than 30 days (src/lib/trash.ts). */
export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ purged: await purgeExpiredTrash() });
}
