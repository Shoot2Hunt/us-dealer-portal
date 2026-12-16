import { NextResponse, type NextRequest } from "next/server";
import { authorize, badBody, guard, readBody, respond } from "@/lib/admin-data/route-helpers";
import { deleteRecord, getRecord, updateRecord } from "@/lib/admin-data/server";

/**
 * One record of a Studio data collection (see ../route.ts).
 *   GET → the record
 *   PUT { values, baseUpdatedAt } → save it (409 if someone else saved since baseUpdatedAt)
 *   DELETE → delete it
 */
type Ctx = { params: Promise<{ collection: string; id: string }> };

const ID = /^[A-Za-z0-9._-]{1,100}$/;

async function check(params: Ctx["params"]) {
  const { collection, id } = await params;
  const auth = await authorize(collection);
  if (auth instanceof NextResponse) return auth;
  if (!ID.test(id) || auth.def.kind === "singleton") return NextResponse.json({ error: "not found" }, { status: 404 });
  return { ...auth, id };
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const c = await check(params);
  if (c instanceof NextResponse) return c;
  return guard(`admin data get ${c.def.key}`, async () => {
    const record = await getRecord(c.def, c.id);
    return record ? NextResponse.json({ record }) : NextResponse.json({ error: `This ${c.def.singular.toLowerCase()} no longer exists` }, { status: 404 });
  });
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const c = await check(params);
  if (c instanceof NextResponse) return c;
  const body = await readBody(req);
  if (!body) return badBody();
  return guard(`admin data update ${c.def.key}`, async () => respond(await updateRecord(c.user, c.def, c.id, body.values, body.baseUpdatedAt)));
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const c = await check(params);
  if (c instanceof NextResponse) return c;
  return guard(`admin data delete ${c.def.key}`, async () => respond(await deleteRecord(c.user, c.def, c.id)));
}
