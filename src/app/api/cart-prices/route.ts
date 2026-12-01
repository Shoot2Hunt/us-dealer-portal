import { NextResponse, type NextRequest } from "next/server";
import { inArray } from "drizzle-orm";
import { db, inventory } from "@/lib/db";
import { getApiUser } from "@/lib/auth/session";
import { loadCatalogContext, toCatalogItem } from "@/lib/catalog";

/**
 * Current prices (and photos) for the items in a dealer's cart (?ids=1,2,3). The cart keeps
 * a price snapshot in the browser; this keeps it in step with the dealer's tier
 * and any Sanity price changes, so the checkout total matches what's charged.
 */
export async function GET(req: NextRequest) {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const ids = (req.nextUrl.searchParams.get("ids") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, 200);
  if (!ids.length) return NextResponse.json({ prices: {}, images: {}, details: {} });

  const [rows, ctx] = await Promise.all([db().select().from(inventory).where(inArray(inventory.id, ids)), loadCatalogContext(user)]);
  const prices: Record<number, number | null> = {};
  // Product photos too, so the cart drawer can show them (and older carts get them).
  const images: Record<number, string | null> = {};
  // Stock and the product page link, for the cart page.
  const details: Record<number, { href: string; stockStatus: string; stockQuantity: number | null }> = {};
  for (const r of rows) {
    const item = toCatalogItem(r, user, ctx);
    prices[r.id] = item?.dealerPrice ?? null;
    if (!item) continue;
    images[r.id] = item.imageUrl;
    details[r.id] = {
      href: `/inventory/${item.store}/${item.productId}${item.variationId ? `?v=${item.variationId}` : ""}`,
      stockStatus: item.stockStatus,
      stockQuantity: item.stockQuantity,
    };
  }
  return NextResponse.json({ prices, images, details }, { headers: { "Cache-Control": "no-store" } });
}
