"use server";

import { revalidatePath } from "next/cache";
import { requireCapability } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { parseProductFilters, productsMatching, setListings } from "@/lib/product-listings";

export type ListingActionState = { at: number; message: string; error?: boolean } | null;

/**
 * Show or hide the ticked products for dealers. `items` are "store:productId"; with
 * `allMatching`, every product matching the page's filters instead (sent as hidden fields).
 */
export async function setListingAction(_prev: ListingActionState, form: FormData): Promise<ListingActionState> {
  const admin = await requireCapability("catalog.manage");
  const listed = form.get("listed") === "1";

  let items: { store: string; productId: number }[];
  if (form.get("allMatching") === "1") {
    items = await productsMatching(parseProductFilters(admin, (k) => form.get(k)?.toString(), "new"));
  } else {
    items = form
      .getAll("items")
      .map((v) => v.toString().match(/^([a-z0-9-]+):(\d{1,12})$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => ({ store: m[1]!, productId: Number(m[2]) }));
  }
  if (!items.length) return { at: Date.now(), message: "Tick at least one product first.", error: true };

  const saved = await setListings(admin, items, listed);
  await audit(admin, listed ? "products.show" : "products.hide", undefined, { count: saved, items: items.slice(0, 200).map((i) => `${i.store}:${i.productId}`) });
  revalidatePath("/admin", "layout");
  revalidatePath("/inventory");

  const n = `${saved.toLocaleString()} product${saved === 1 ? "" : "s"}`;
  return { at: Date.now(), message: listed ? `${n} now shown to dealers.` : `${n} hidden from dealers. Sync won't bring them back.` };
}
