import "server-only";
import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import { and, count, desc, eq, gt, inArray, lte } from "drizzle-orm";
import { db, trashItems, type User } from "@/lib/db";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/errors";
import { sanity } from "@/sanity/content";
import { restoreTrashedRecord } from "@/lib/admin-data/server";
import { trashExpiry, type SanitySnapshot, type TrashItemView, type TrashResult } from "@/lib/trash-shared";

/**
 * Studio → Trash (src/sanity/components/trash-pane.tsx). Deleted Studio items wait here for
 * TRASH_DAYS, then are removed for good: by the daily cron (/api/cron/trash) and whenever the
 * trash is opened, so an expired item is never shown or restored even if the cron is late.
 *
 * Postgres rows (admin data) are moved here by deleteRecord and put back by the server.
 * Sanity documents are snapshotted here by Studio before it deletes them, and Studio recreates
 * them itself on restore; the server then only takes them out of the trash.
 */

const MAX_ITEMS = 1000;

/** Remove everything past its 30 days. Returns how many went. */
export async function purgeExpiredTrash(): Promise<number> {
  const gone = await db().delete(trashItems).where(lte(trashItems.expiresAt, new Date())).returning({ id: trashItems.id });
  return gone.length;
}

/** Not yet expired, and of this kind when one is given. */
const live = (kind?: string) => and(gt(trashItems.expiresAt, new Date()), kind ? eq(trashItems.kind, kind) : undefined);

/** Everything in the trash, or one list's share of it (`kind`: a collection key or Sanity type). */
export async function listTrash(kind?: string): Promise<TrashItemView[]> {
  await purgeExpiredTrash();
  const rows = await db().select().from(trashItems).where(live(kind)).orderBy(desc(trashItems.deletedAt)).limit(MAX_ITEMS);
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    kind: r.kind,
    itemId: r.itemId,
    title: r.title,
    deletedAt: r.deletedAt.toISOString(),
    deletedByEmail: r.deletedByEmail,
    expiresAt: r.expiresAt.toISOString(),
    // Sanity documents are public content, and Studio needs them to restore. Postgres rows
    // (contact messages and the like) never leave the server.
    ...(r.source === "sanity" ? { snapshot: r.data as SanitySnapshot } : {}),
  }));
}

/** How many items of this kind are in the trash, for the "Trash" link under each Studio list. */
export async function countTrash(kind?: string): Promise<number> {
  const [r] = await db().select({ n: count() }).from(trashItems).where(live(kind));
  return r?.n ?? 0;
}

/** Studio is about to delete a Sanity document: keep a copy first. Returns the trash item id. */
export async function trashSanityDocument(user: User, doc: { type: string; documentId: string; title: string; snapshot: SanitySnapshot }): Promise<string> {
  const id = randomUUID();
  await db().insert(trashItems).values({
    id,
    source: "sanity",
    kind: doc.type,
    itemId: doc.documentId,
    title: doc.title.slice(0, 200),
    data: doc.snapshot,
    deletedById: user.id,
    deletedByEmail: user.email,
    expiresAt: trashExpiry(),
  });
  await audit(user, "sanity.delete", `${doc.type}:${doc.documentId}`, { summary: doc.title, trash: true });
  return id;
}

/**
 * Put a deleted Sanity document back, draft and published halves together. createIfNotExists:
 * trying again after a half-finished restore is safe, and never overwrites a newer version.
 */
async function recreateInSanity(snapshot: SanitySnapshot): Promise<string | null> {
  const token = process.env.SANITY_API_WRITE_TOKEN;
  if (!token) return "Pages, blog posts and announcements can't be restored from here on this site yet (SANITY_API_WRITE_TOKEN is missing). Restore it from Trash in Studio.";
  try {
    const tx = sanity.withConfig({ token, useCdn: false }).transaction();
    for (const half of [snapshot.published, snapshot.draft]) {
      if (!half) continue;
      const doc = { ...half };
      // Sanity sets these itself.
      delete doc._rev;
      delete doc._updatedAt;
      tx.createIfNotExists(doc as { _id: string; _type: string });
    }
    await tx.commit({ visibility: "sync" });
    revalidateTag("sanity", { expire: 0 });
    return null;
  } catch (err) {
    return `Sanity refused it (ref ${reportError("trash restore sanity", err)}). It's still in the trash.`;
  }
}

/**
 * Restore these items. Postgres rows go back into their tables here. Sanity documents must
 * already be back in Sanity (Studio does that first), so they're only taken out of the trash,
 * unless `recreate` asks for them to be put back from here too (the portal's Trash page).
 */
export async function restoreTrash(user: User, ids: string[], recreate = false): Promise<TrashResult[]> {
  await purgeExpiredTrash();
  const rows = ids.length ? await db().select().from(trashItems).where(inArray(trashItems.id, ids)) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const results: TrashResult[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (!item) {
      results.push({ id, ok: false, error: "It's no longer in the trash (restored, deleted, or past its 30 days)." });
      continue;
    }
    if (item.source === "data") {
      results.push(await restoreTrashedRecord(user, item));
      continue;
    }
    if (recreate) {
      const error = await recreateInSanity(item.data as SanitySnapshot);
      if (error) {
        results.push({ id, ok: false, error });
        continue;
      }
    }
    await db().delete(trashItems).where(eq(trashItems.id, id));
    await audit(user, "sanity.restore", `${item.kind}:${item.itemId}`, { summary: item.title });
    results.push({ id, ok: true });
  }
  return results;
}

/**
 * Delete items for good: the given ones, everything of one kind (one list's trash), or the
 * whole trash. `undo` is Studio taking back a copy it just made because the Sanity delete then
 * failed: not recorded as a purge.
 */
export async function deleteFromTrash(user: User, which: { ids: string[] } | { all: true; kind?: string }, undo = false): Promise<number> {
  const picked = "all" in which ? (which.kind ? eq(trashItems.kind, which.kind) : undefined) : inArray(trashItems.id, which.ids.length ? which.ids : ["-"]);
  // An undo only ever takes back the admin's own Sanity copies.
  const where = undo ? and(picked, eq(trashItems.source, "sanity"), eq(trashItems.deletedById, user.id)) : picked;
  const gone = await db().delete(trashItems).where(where).returning({ id: trashItems.id, kind: trashItems.kind, itemId: trashItems.itemId, title: trashItems.title });
  if (!undo && gone.length) {
    await audit(user, "all" in which ? "trash.empty" : "trash.delete", "all" in which && which.kind ? `trash:${which.kind}` : "trash", { count: gone.length, items: gone.slice(0, 50).map((g) => `${g.kind}:${g.itemId} ${g.title}`) });
  }
  return gone.length;
}
