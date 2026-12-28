import { NextResponse, type NextRequest } from "next/server";
import { getApiUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { guard } from "@/lib/admin-data/route-helpers";
import { restoreTrash } from "@/lib/trash";

/**
 * POST { ids } → restore these trash items (src/lib/trash.ts). Answers { results }: one
 * { id, ok, error? } per id, so a bulk restore reports exactly which ones couldn't go back.
 * Sanity documents must already have been recreated by Studio, or send `recreate: true` (the
 * portal's own Trash page) to have the server put them back.
 */
export async function POST(req: NextRequest) {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ error: "signin" }, { status: 401 });
  if (!can(user, "content.edit")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { ids?: unknown; recreate?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === "string" && x.length <= 100).slice(0, 1000) : [];
  if (!ids.length) return NextResponse.json({ error: "Nothing selected" }, { status: 400 });
  return guard("trash restore", async () => NextResponse.json({ results: await restoreTrash(user, [...new Set(ids)], body?.recreate === true) }));
}
