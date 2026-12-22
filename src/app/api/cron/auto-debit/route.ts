import { NextResponse, type NextRequest } from "next/server";
import { isCronRequest } from "@/lib/cron";
import { runAutoDebit } from "@/lib/auto-debit";

export const maxDuration = 300;

/** Every morning: charge net-terms invoices that reached their auto-debit day (src/lib/auto-debit.ts). */
export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { skipped, results } = await runAutoDebit();
  return NextResponse.json({
    skipped,
    orders: results.length,
    charged: results.filter((r) => r.charged.length).map((r) => r.number),
    failed: results.filter((r) => r.failed.length).map((r) => ({ order: r.number, reasons: r.failed })),
  });
}
