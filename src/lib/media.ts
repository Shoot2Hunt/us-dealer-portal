import "server-only";
import { sql } from "drizzle-orm";
import { db, promotions, trashItems } from "@/lib/db";
import { sanity } from "@/sanity/content";
import { MEDIA_PAGE, type MediaItem } from "./media-shared";

/** The images uploaded to Sanity's image CDN: logos, banners and pictures for pages (/admin/media). */

const token = () => process.env.SANITY_API_WRITE_TOKEN;
const client = () => sanity.withConfig({ token: token() || process.env.SANITY_API_READ_TOKEN, useCdn: false });
export const canUpload = () => Boolean(token());
export const NO_UPLOADS = "Image uploads aren't set up on this site yet (SANITY_API_WRITE_TOKEN is missing). Everything else can still be saved.";

const FIELDS = `{"id": _id, url, "name": coalesce(originalFilename, "Untitled"), size, "width": metadata.dimensions.width, "height": metadata.dimensions.height, "uploadedAt": _createdAt}`;

/** One page of images, newest first, and whether there are more. */
export async function listMedia(page: number, q = ""): Promise<{ items: MediaItem[]; more: boolean }> {
  const start = (page - 1) * MEDIA_PAGE;
  // Each word can match anywhere it starts one in the file name.
  const words = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 8).map((w) => `${w}*`);
  const found = await client().fetch<MediaItem[]>(`*[_type == "sanity.imageAsset"${words.length ? " && originalFilename match $words" : ""}] | order(_createdAt desc)[$start...$end]${FIELDS}`, { start, end: start + MEDIA_PAGE + 1, words }, { cache: "no-store" });
  return { items: found.slice(0, MEDIA_PAGE), more: found.length > MEDIA_PAGE };
}

export async function uploadMedia(bytes: Buffer, filename: string, contentType: string): Promise<MediaItem> {
  const a = await sanity.withConfig({ token: token() }).assets.upload("image", bytes, { filename: filename.slice(0, 200), contentType });
  return { id: a._id, url: a.url, name: a.originalFilename ?? filename, size: a.size, width: a.metadata.dimensions.width, height: a.metadata.dimensions.height, uploadedAt: a._createdAt };
}

const KIND: Record<string, string> = { brand: "Brand", siteSettings: "General settings", headerSettings: "Header", page: "Page", post: "Blog post" };

/** Everywhere an image is used, in words. Empty: safe to delete. */
export async function mediaUses(id: string): Promise<string[]> {
  // image-<hash>-<WxH>-<ext>: the hash is in every address of the image, whatever its size options.
  const hash = id.split("-")[1] ?? id;
  const [docs, promos, trash] = await Promise.all([
    sanity.withConfig({ token: token() }).fetch<{ type: string; name: string | null }[]>(
      `*[!(_type match "sanity.*") && (references($id) || (_type in ["page", "post"] && (string::split(coalesce(html, ""), $hash)[1] != null || string::split(coalesce(css, ""), $hash)[1] != null)))][0...20]{"type": _type, "name": coalesce(title, name)}`,
      { id, hash }, { perspective: "raw", cache: "no-store" },
    ),
    db().select({ title: promotions.title }).from(promotions).where(sql`${promotions.imageUrl} like ${`%${hash}%`}`).limit(20),
    // Restoring something from the trash needs its pictures too.
    db().select({ title: trashItems.title }).from(trashItems).where(sql`${trashItems.data}::text like ${`%${hash}%`}`).limit(20),
  ]);
  return [
    ...new Set([
      ...docs.map((d) => `${KIND[d.type] ?? d.type}${d.name ? ` “${d.name}”` : ""}`),
      ...promos.map((p) => `Promotion “${p.title}”`),
      ...trash.map((t) => `“${t.title}” in Trash`),
    ]),
  ];
}

export async function deleteMedia(id: string): Promise<void> {
  await sanity.withConfig({ token: token(), useCdn: false }).delete(id);
}
