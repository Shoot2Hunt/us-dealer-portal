import { NextResponse } from "next/server";
import { authorize, guard } from "@/lib/admin-data/route-helpers";
import { latestReply } from "@/lib/contact-inbox";

/** GET → the newest answer someone emailed back. Checked every so often while Messages is open. */
export async function GET() {
  const auth = await authorize("contactMessages");
  if (auth instanceof NextResponse) return auth;
  return guard("latest contact reply", async () => NextResponse.json({ latest: await latestReply() }));
}
