import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";

/**
 * "Still here" from the idle timer (src/components/idle-timer.tsx) when someone is clicking,
 * typing or scrolling without loading pages. The proxy records the activity on the way in;
 * this only reports whether the session is still good.
 */
export async function POST() {
  const user = await getCurrentUser();
  return user ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: "unauthorized" }, { status: 401 });
}
