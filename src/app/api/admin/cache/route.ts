import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { getApiUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { audit } from "@/lib/audit";
import { PORTAL_DATA_TAG } from "@/lib/portal-data";

/**
 * Studio → Settings → Cache → "Purge cache". Throws away everything the portal has cached:
 * Sanity content (normally refreshed every 30 seconds), settings and prices from Postgres, and every rendered page, so the next
 * visit to each page is built fresh. Studio runs on this same site, so the portal session
 * cookie comes along. Admins and super admins only (cache.purge in src/lib/auth/roles.ts).
 */
export async function POST() {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ error: "signin" }, { status: 401 });
  if (!can(user, "cache.purge")) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  revalidateTag("sanity", { expire: 0 });
  revalidateTag(PORTAL_DATA_TAG, { expire: 0 });
  revalidatePath("/", "layout");
  await audit(user, "cache.purge", "site");
  return NextResponse.json({ ok: true, purgedAt: new Date().toISOString(), by: user.name });
}
