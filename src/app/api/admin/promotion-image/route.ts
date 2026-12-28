import { NextResponse, type NextRequest } from "next/server";
import { authorize, guard } from "@/lib/admin-data/route-helpers";
import { sniffType } from "@/lib/license-docs";
import { sanity } from "@/sanity/content";

export const maxDuration = 60;

/** Vercel caps a request at 4.5MB. The editor shrinks bigger photos before sending them. */
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Banner image for a promotion (/admin/promotions): uploaded to Sanity's image CDN, the same
 * place Studio puts them. Returns its URL, which the promotion is then saved with.
 */
export async function POST(req: NextRequest) {
  const auth = await authorize("promotions");
  if (auth instanceof NextResponse) return auth;
  const token = process.env.SANITY_API_WRITE_TOKEN;
  if (!token) return NextResponse.json({ error: "Image uploads aren't set up on this site yet (SANITY_API_WRITE_TOKEN is missing). Everything else can still be saved." }, { status: 503 });

  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose an image to upload." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "That image is too large (4MB max)." }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const contentType = sniffType(bytes);
  if (!contentType?.startsWith("image/")) return NextResponse.json({ error: "Use a JPG, PNG or WebP image." }, { status: 422 });

  return guard("promotion image upload", async () => {
    const asset = await sanity.withConfig({ token }).assets.upload("image", bytes, { filename: file.name.slice(0, 200), contentType });
    return NextResponse.json({ url: asset.url });
  });
}
