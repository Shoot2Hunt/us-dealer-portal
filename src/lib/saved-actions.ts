"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { isStoreKey } from "@/lib/woo/stores";
import * as saved from "@/lib/saved-items";
import type { SavedKey, SavedList } from "@/lib/saved-items";

/** Server actions behind the heart (components/saved-lists.tsx) and Account → Wishlists. */

const id = (n: unknown) => (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null);
const cleanName = (name: unknown) => (typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, 60) : "");

function cleanKey(k: SavedKey): SavedKey | null {
  const productId = id(k?.productId);
  const variationId = id(k?.variationId);
  return k && isStoreKey(k.store) && productId && variationId !== null ? { store: k.store, productId, variationId } : null;
}

/** Put an item in a list or take it out. Returns the new state. */
export async function toggleSaved(key: SavedKey, listId: number, on: boolean): Promise<boolean> {
  const user = await requireUser();
  const k = cleanKey(key);
  const list = id(listId);
  if (!k || list === null || !(await saved.ownsList(user.id, list))) return !on;
  await saved.setSaved(user.id, list, k, on, on ? await saved.currentPrice(user, k).catch(() => null) : undefined);
  return on;
}

/** A new list, optionally saving an item into it straight away (the heart's "New list"). */
export async function createSavedList(name: string, withItem?: SavedKey): Promise<SavedList | { error: string }> {
  const user = await requireUser();
  const n = cleanName(name);
  if (!n) return { error: "Give the wishlist a name." };
  const list = await saved.createList(user.id, n);
  if ("error" in list) return list;
  const k = withItem && cleanKey(withItem);
  if (k) await saved.setSaved(user.id, list.id, k, true, await saved.currentPrice(user, k).catch(() => null));
  return list;
}

export async function renameSavedList(listId: number, name: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const n = cleanName(name);
  const list = id(listId);
  if (!n) return { error: "Give the wishlist a name." };
  if (!list) return { error: "The default wishlist can't be renamed." };
  await saved.renameList(user.id, list, n);
  refresh();
  return {};
}

export async function deleteSavedList(listId: number) {
  const user = await requireUser();
  const list = id(listId);
  if (!list) return;
  await saved.deleteList(user.id, list);
  refresh();
}

/** Move a saved item from one of the dealer's lists to another. */
export async function moveSavedItem(key: SavedKey, from: number, to: number) {
  const user = await requireUser();
  const k = cleanKey(key);
  const a = id(from);
  const b = id(to);
  if (!k || a === null || b === null || !(await saved.ownsList(user.id, a)) || !(await saved.ownsList(user.id, b))) return;
  await saved.moveSaved(user.id, k, a, b);
  refresh();
}

/** The dealer's note on a saved item. Empty clears it. */
export async function saveItemNote(key: SavedKey, listId: number, note: string) {
  const user = await requireUser();
  const k = cleanKey(key);
  const list = id(listId);
  if (!k || list === null) return;
  const text = typeof note === "string" ? note.trim().slice(0, 500) : "";
  await saved.setNote(user.id, list, k, text || null);
  refresh();
}
