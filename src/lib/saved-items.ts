import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, inventory, savedItems, savedLists, type User } from "@/lib/db";
import { loadCatalogContext, toCatalogItem, type CatalogItem } from "@/lib/catalog";

/**
 * Products a dealer saved (the heart on the inventory and product pages), in lists they make.
 * List 0 is the default list, "Saved items", which every account has without a row.
 */

export type SavedKey = { store: string; productId: number; variationId: number };
export type SavedList = { id: number; name: string };
/** What the heart needs: the dealer's lists, and which lists each saved item is in ("store:product:variation" → list ids). */
export type SavedState = { lists: SavedList[]; saved: Record<string, number[]> };

export const DEFAULT_LIST: SavedList = { id: 0, name: "Saved items" };
export const MAX_LISTS = 50;
export const savedKeyOf = (k: SavedKey) => `${k.store}:${k.productId}:${k.variationId}`;

/** The dealer's own lists, default first, then oldest first. */
export async function getLists(userId: string): Promise<SavedList[]> {
  const rows = await db().select({ id: savedLists.id, name: savedLists.name }).from(savedLists).where(eq(savedLists.userId, userId)).orderBy(asc(savedLists.createdAt));
  return [DEFAULT_LIST, ...rows];
}

export async function getSavedState(userId: string): Promise<SavedState> {
  const [lists, rows] = await Promise.all([
    getLists(userId),
    db()
      .select({ store: savedItems.store, productId: savedItems.productId, variationId: savedItems.variationId, listId: savedItems.listId })
      .from(savedItems)
      .where(eq(savedItems.userId, userId)),
  ]);
  const saved: Record<string, number[]> = {};
  for (const r of rows) (saved[savedKeyOf(r)] ??= []).push(r.listId);
  return { lists, saved };
}

/** True when the list is the default one or one of this user's own. */
export async function ownsList(userId: string, listId: number): Promise<boolean> {
  if (listId === 0) return true;
  const [row] = await db().select({ id: savedLists.id }).from(savedLists).where(and(eq(savedLists.id, listId), eq(savedLists.userId, userId)));
  return Boolean(row);
}

const itemIn = (userId: string, listId: number, i: SavedKey) =>
  and(eq(savedItems.userId, userId), eq(savedItems.listId, listId), eq(savedItems.store, i.store), eq(savedItems.productId, i.productId), eq(savedItems.variationId, i.variationId));

/** What this dealer pays for the item right now (null if it isn't offered to them), to remember at save time. */
export async function currentPrice(user: User, item: SavedKey): Promise<number | null> {
  const [[row], ctx] = await Promise.all([
    db().select().from(inventory).where(and(eq(inventory.store, item.store), eq(inventory.productId, item.productId), eq(inventory.variationId, item.variationId))),
    loadCatalogContext(user),
  ]);
  return row ? (toCatalogItem(row, user, ctx)?.dealerPrice ?? null) : null;
}

/** Put an item in a list (remembering its price then) or take it out. */
export async function setSaved(userId: string, listId: number, item: SavedKey, on: boolean, price?: number | null) {
  if (!on) {
    await db().delete(savedItems).where(itemIn(userId, listId, item));
  } else {
    await db().insert(savedItems).values({ userId, listId, ...item, savedPrice: price != null ? price.toFixed(2) : null }).onConflictDoNothing();
  }
}

/** Move an item to another list, keeping its note, saved price and date. Already in that list: just leaves this one. */
export async function moveSaved(userId: string, item: SavedKey, from: number, to: number) {
  const [row] = await db().select().from(savedItems).where(itemIn(userId, from, item));
  if (!row || from === to) return;
  await db().batch([
    db().insert(savedItems).values({ userId, listId: to, ...item, note: row.note, savedPrice: row.savedPrice, createdAt: row.createdAt }).onConflictDoNothing(),
    db().delete(savedItems).where(itemIn(userId, from, item)),
  ]);
}

export async function setNote(userId: string, listId: number, item: SavedKey, note: string | null) {
  await db().update(savedItems).set({ note }).where(itemIn(userId, listId, item));
}

export async function createList(userId: string, name: string): Promise<SavedList | { error: string }> {
  const lists = await getLists(userId);
  if (lists.length - 1 >= MAX_LISTS) return { error: `You can have up to ${MAX_LISTS} lists.` };
  if (lists.some((l) => l.name.toLowerCase() === name.toLowerCase())) return { error: "You already have a list with that name." };
  const [row] = await db().insert(savedLists).values({ userId, name }).returning({ id: savedLists.id, name: savedLists.name });
  return row!;
}

export async function renameList(userId: string, listId: number, name: string) {
  await db().update(savedLists).set({ name }).where(and(eq(savedLists.id, listId), eq(savedLists.userId, userId)));
}

/** Delete a list and what was saved in it (the same products in other lists stay). */
export async function deleteList(userId: string, listId: number) {
  if (!(await ownsList(userId, listId)) || listId === 0) return;
  await db().batch([
    db().delete(savedItems).where(and(eq(savedItems.userId, userId), eq(savedItems.listId, listId))),
    db().delete(savedLists).where(and(eq(savedLists.id, listId), eq(savedLists.userId, userId))),
  ]);
}

/**
 * One list's items, newest first, priced for the dealer like the inventory page. `item` is null
 * when the product is gone or no longer offered to them (so they can still remove it).
 */
export type SavedRow = SavedKey & { savedAt: Date; note: string | null; savedPrice: number | null; item: CatalogItem | null };

export async function listSavedItems(user: User, listId: number): Promise<SavedRow[]> {
  const [rows, ctx] = await Promise.all([
    db()
      .select({ saved: savedItems, row: inventory })
      .from(savedItems)
      .leftJoin(
        inventory,
        and(eq(inventory.store, savedItems.store), eq(inventory.productId, savedItems.productId), eq(inventory.variationId, savedItems.variationId)),
      )
      .where(and(eq(savedItems.userId, user.id), eq(savedItems.listId, listId)))
      .orderBy(desc(savedItems.createdAt))
      .limit(500),
    loadCatalogContext(user),
  ]);
  return rows.map(({ saved, row }) => ({
    store: saved.store,
    productId: saved.productId,
    variationId: saved.variationId,
    savedAt: saved.createdAt,
    note: saved.note,
    savedPrice: saved.savedPrice === null ? null : Number(saved.savedPrice),
    item: row ? toCatalogItem(row, user, ctx) : null,
  }));
}
