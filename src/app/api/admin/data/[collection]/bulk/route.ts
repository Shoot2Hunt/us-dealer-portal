import { NextResponse, type NextRequest } from "next/server";
import { authorize, guard } from "@/lib/admin-data/route-helpers";
import { bulkRecords } from "@/lib/admin-data/server";

/**
 * POST { ids, action } → run one action on many records of a list (Studio bulk actions).
 * action: "delete" (to the trash) or the id of one of the collection's `bulk` changes
 * (src/lib/admin-data/defs.ts). Answers { results }: one { id, ok, error? } per id.
 */
type Ctx = { params: Promise<{ collection: string }> };

const ID = /^[A-Za-z0-9._-]{1,100}$/;

export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = await authorize((await params).collection);
  if (auth instanceof NextResponse) return auth;
  const { user, def } = auth;
  if (def.kind !== "list") return NextResponse.json({ error: "Bulk actions are for lists" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { ids?: unknown; action?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.filter((x): x is string => typeof x === "string" && ID.test(x)))].slice(0, 500) : [];
  const action = typeof body?.action === "string" ? body.action : "";
  if (!ids.length) return NextResponse.json({ error: "Nothing selected" }, { status: 400 });
  if (action === "delete" ? !def.canDelete : !def.bulk?.some((a) => a.id === action)) return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  return guard(`admin data bulk ${def.key} ${action}`, async () => NextResponse.json({ results: await bulkRecords(user, def, ids, action) }));
}
