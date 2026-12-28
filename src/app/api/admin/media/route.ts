import { NextResponse, type NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { authorize, guard } from "@/lib/admin-data/route-helpers";
import { sniffType } from "@/lib/license-docs";
import { canUpload, deleteMedia, listMedia, mediaUses, NO_UPLOADS, uploadMedia } from "@/lib/media";

export const maxDuration = 60;

/** Vercel caps a request at 4.5MB. The browser shrinks bigger photos before sending them. */
const MAX_BYTES = 4 * 1024 * 1024;
const ID = /^image-\w+-\d+x\d+-\w+$/;

/**
 * The media library (/admin/media), for people who can edit content.
 *   GET ?page=&q=  → { items, more }, newest first
 *   GET ?uses=<id> → { uses }: where an image is used
 *   POST (form, `file`) → upload one image, { item }
 *   DELETE ?id=    → remove one that isn't used anywhere
 */
export async function GET(req: NextRequest) {
  const auth = await authorize("page");
  if (auth instanceof NextResponse) return auth;
  const p = req.nextUrl.searchParams;
  const uses = p.get("uses");
  return guard("media list", async () => {
    if (uses !== null) return ID.test(uses) ? NextResponse.json({ uses: await mediaUses(uses) }) : NextResponse.json({ error: "Not an image" }, { status: 400 });
    return NextResponse.json(await listMedia(Math.min(1000, Math.max(1, Math.floor(Number(p.get("page"))) || 1)), (p.get("q") ?? "").slice(0, 100)));
  });
}

export async function POST(req: NextRequest) {
  const auth = await authorize("page");
  if (auth instanceof NextResponse) return auth;
  if (!canUpload()) return NextResponse.json({ error: NO_UPLOADS }, { status: 503 });
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose an image to upload." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "That image is too large (4MB max)." }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const contentType = sniffType(bytes);
  if (!contentType?.startsWith("image/")) return NextResponse.json({ error: "Use a JPG, PNG or WebP image." }, { status: 422 });
  return guard("media upload", async () => NextResponse.json({ item: await uploadMedia(bytes, file.name, contentType) }));
}

export async function DELETE(req: NextRequest) {
  const auth = await authorize("page");
  if (auth instanceof NextResponse) return auth;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!ID.test(id)) return NextResponse.json({ error: "Not an image" }, { status: 400 });
  if (!canUpload()) return NextResponse.json({ error: NO_UPLOADS }, { status: 503 });
  return guard("media delete", async () => {
    const uses = await mediaUses(id);
    if (uses.length) return NextResponse.json({ error: `This image is still used: ${uses.slice(0, 5).join(", ")}. Take it out there first.`, uses }, { status: 409 });
    await deleteMedia(id);
    await audit(auth.user, "media.delete", `media:${id}`);
    return NextResponse.json({ ok: true });
  });
}
