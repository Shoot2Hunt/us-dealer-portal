import "server-only";
import type { User } from "@/lib/db";
import { getCatalog } from "@/lib/catalog";
import { promotions as def } from "@/lib/admin-data/defs";
import { getRecord } from "@/lib/admin-data/server";
import type { PickItem, PromotionRecord } from "@/lib/promotion-edit";

export async function loadPromotion(id: string) {
  return (await getRecord(def, id)) as PromotionRecord | null;
}

/** What dealers can see, for picking products and categories. */
export async function loadPickItems(user: User): Promise<PickItem[]> {
  return (await getCatalog(user)).map(({ store, productId, name, sku, categories }) => ({ store, productId, name, sku, categories }));
}
