"use server";

import { requireUser } from "@/lib/auth/session";
import { setAlert } from "@/lib/stock-alerts";
import { isStoreKey } from "@/lib/woo/stores";

const id = (n: unknown) => (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null);

/** Turn "Notify me when it's back in stock" on or off for one item. Returns the new state. */
export async function toggleStockAlert(item: { store: string; productId: number; variationId: number }, on: boolean): Promise<boolean> {
  const user = await requireUser();
  const productId = id(item.productId);
  const variationId = id(item.variationId);
  if (!isStoreKey(item.store) || !productId || variationId === null) return !on;
  await setAlert(user.id, { store: item.store, productId, variationId }, on);
  return on;
}
