import { NextResponse, type NextRequest } from "next/server";
import { authorize, badBody, guard, readBody, respond } from "@/lib/admin-data/route-helpers";
import { createRecord, getRecord, getSettingsForStudio, listRecords, newMessageCount, saveSettingsRecord } from "@/lib/admin-data/server";

/**
 * Studio data panes (src/sanity/data): admin-edited data kept in Postgres, not Sanity.
 *   GET  → every record (lists), one per brand (brand rules), or the settings object
 *   GET ?count=new → contactMessages only: how many are still New
 *   POST { values } → create a record (lists)
 *   PUT  { values, baseUpdatedAt } → save the settings object (settings only)
 * Admins with content.edit only (src/lib/auth/roles.ts).
 */
type Ctx = { params: Promise<{ collection: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = await authorize((await params).collection);
  if (auth instanceof NextResponse) return auth;
  const { def } = auth;
  return guard(`admin data list ${def.key}`, async () => {
    if (def.kind === "singleton") return NextResponse.json({ record: await getSettingsForStudio(def) });
    if (def.key === "contactMessages" && req.nextUrl.searchParams.get("count") === "new") return NextResponse.json({ count: await newMessageCount() });
    if (def.kind === "keyed") {
      const records = await Promise.all((def.fixedIds ?? []).map((f) => getRecord(def, f.id)));
      return NextResponse.json({ records: records.filter(Boolean) });
    }
    return NextResponse.json({ records: await listRecords(def) });
  });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const auth = await authorize((await params).collection);
  if (auth instanceof NextResponse) return auth;
  const body = await readBody(req);
  if (!body) return badBody();
  return guard(`admin data create ${auth.def.key}`, async () => respond(await createRecord(auth.user, auth.def, body.values, body.mode)));
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const auth = await authorize((await params).collection);
  if (auth instanceof NextResponse) return auth;
  if (auth.def.kind !== "singleton") return NextResponse.json({ error: "Save one record at /api/admin/data/<collection>/<id>" }, { status: 400 });
  const body = await readBody(req);
  if (!body) return badBody();
  return guard(`admin data save ${auth.def.key}`, async () => respond(await saveSettingsRecord(auth.user, auth.def, body.values, body.baseUpdatedAt, body.mode)));
}
