import { NextResponse, type NextRequest } from "next/server";
import { getApiUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { guard } from "@/lib/admin-data/route-helpers";
import { countTrash, deleteFromTrash, listTrash, trashSanityDocument } from "@/lib/trash";
import type { SanitySnapshot } from "@/lib/trash-shared";

/**
 * Studio → Trash (src/lib/trash.ts).
 *   GET → everything in the trash, newest first (expired items are removed first);
 *         ?kind=page → one list's share (a Sanity type or collection key); &count=1 → { count } only
 *   POST { type, documentId, title, snapshot } → keep a copy of a Sanity document Studio is about to delete
 *   DELETE { ids } → delete these for good; { all: true, kind? } → empty the trash (or one list's share);
 *          { ids, undo: true } → take back a copy whose Sanity delete then failed
 * Admins with content.edit only (src/lib/auth/roles.ts). Restore: ./restore.
 */

const MAX_BODY = 4 * 1024 * 1024;
const TYPE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const DOC_ID = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/;

async function signedIn() {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ error: "signin" }, { status: 401 });
  if (!can(user, "content.edit")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return user;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export async function GET(req: NextRequest) {
  const user = await signedIn();
  if (user instanceof NextResponse) return user;
  const kind = req.nextUrl.searchParams.get("kind") ?? undefined;
  if (kind !== undefined && !TYPE.test(kind)) return NextResponse.json({ error: "Unknown list" }, { status: 400 });
  if (req.nextUrl.searchParams.get("count") === "1") return guard("trash count", async () => NextResponse.json({ count: await countTrash(kind) }));
  return guard("trash list", async () => NextResponse.json({ items: await listTrash(kind) }));
}

export async function POST(req: NextRequest) {
  const user = await signedIn();
  if (user instanceof NextResponse) return user;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return NextResponse.json({ error: "This document is too large to keep in the trash." }, { status: 413 });
  const body = (await req.json().catch(() => null)) as unknown;
  if (!isObject(body)) return NextResponse.json({ error: "Send { type, documentId, title, snapshot }" }, { status: 400 });
  const { type, documentId, title, snapshot } = body;
  if (typeof type !== "string" || !TYPE.test(type) || typeof documentId !== "string" || !DOC_ID.test(documentId) || documentId.startsWith("drafts.")) {
    return NextResponse.json({ error: "Unknown document" }, { status: 400 });
  }
  if (!isObject(snapshot)) return NextResponse.json({ error: "Missing the document's contents" }, { status: 400 });
  // Each half must be this document, so a restore can only ever recreate what was deleted.
  const half = (v: unknown, id: string) => (v === undefined || v === null ? null : isObject(v) && v._id === id && v._type === type ? v : false);
  const published = half(snapshot.published, documentId);
  const draft = half(snapshot.draft, `drafts.${documentId}`);
  if (published === false || draft === false || (!published && !draft)) return NextResponse.json({ error: "The document's contents don't match it" }, { status: 400 });

  return guard("trash add", async () => {
    const id = await trashSanityDocument(user, {
      type,
      documentId,
      title: typeof title === "string" && title.trim() ? title.trim() : "Untitled",
      snapshot: { published, draft } satisfies SanitySnapshot,
    });
    return NextResponse.json({ id });
  });
}

export async function DELETE(req: NextRequest) {
  const user = await signedIn();
  if (user instanceof NextResponse) return user;
  const body = (await req.json().catch(() => null)) as unknown;
  if (!isObject(body)) return NextResponse.json({ error: "Send { ids } or { all: true }" }, { status: 400 });
  if (body.all === true) {
    const kind = typeof body.kind === "string" && TYPE.test(body.kind) ? body.kind : undefined;
    if (body.kind !== undefined && !kind) return NextResponse.json({ error: "Unknown list" }, { status: 400 });
    return guard("trash empty", async () => NextResponse.json({ deleted: await deleteFromTrash(user, { all: true, kind }) }));
  }
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string" && x.length <= 100).slice(0, 1000) : [];
  if (!ids.length) return NextResponse.json({ error: "Nothing selected" }, { status: 400 });
  return guard("trash delete", async () => NextResponse.json({ deleted: await deleteFromTrash(user, { ids }, body.undo === true) }));
}
