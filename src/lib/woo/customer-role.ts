import "server-only";
import { and, eq } from "drizzle-orm";
import { db, storeCustomers, type User } from "@/lib/db";
import { reportError } from "@/lib/errors";
import { woo } from "./client";
import { configuredStores, type StoreConfig } from "./stores";

/**
 * A dealer on Net terms gets the "Net 30 Dealer" role in each WooCommerce store. Woo's REST API
 * can't set roles, so the customer meta below is set instead and the store's Code Snippets
 * snippet (wordpress/dealer-portal-customer-role.php) turns it into the role.
 *
 * A dealer with no customer account in a store yet gets the meta when ensureWooCustomer creates
 * one at their first order (see wooNet30Meta).
 */
export const NET30_META_KEY = "_dealer_portal_net30";

/** On Net terms (any number of days) = the Net 30 Dealer role. */
export const onNetTerms = (user: Pick<User, "paymentTermsDays">) => user.paymentTermsDays !== null;

export const wooNet30Meta = (user: Pick<User, "paymentTermsDays">) => ({ key: NET30_META_KEY, value: onNetTerms(user) ? "yes" : "no" });

async function findCustomer(store: StoreConfig, user: User): Promise<number | null> {
  const [link] = await db()
    .select({ id: storeCustomers.wooCustomerId })
    .from(storeCustomers)
    .where(and(eq(storeCustomers.userId, user.id), eq(storeCustomers.store, store.key)));
  if (link) return link.id;
  const found = await woo<{ id: number }[]>(store, "/customers", { query: { email: user.email, role: "all" } });
  const id = found.data[0]?.id ?? null;
  if (id) await db().insert(storeCustomers).values({ userId: user.id, store: store.key, wooCustomerId: id }).onConflictDoNothing();
  return id;
}

/**
 * Bring each store's role for this dealer in line with their terms. Never throws: returns a
 * message to show when a store couldn't be updated (the portal save itself still counts).
 */
export async function syncWooNet30Role(user: User): Promise<{ ok: true } | { ok: false; message: string }> {
  const failed: string[] = [];
  for (const store of configuredStores()) {
    try {
      const id = await findCustomer(store, user);
      // No customer there yet: they get the role when their first order creates one.
      if (!id) continue;
      await woo(store, `/customers/${id}`, { method: "PUT", body: { meta_data: [wooNet30Meta(user)] } });
    } catch (err) {
      reportError(`woo net30 role ${store.key}`, err);
      failed.push(store.name);
    }
  }
  return failed.length
    ? { ok: false, message: `Couldn't update the Net 30 Dealer role in ${failed.join(", ")}. Save again to retry, or set it in WordPress → Users.` }
    : { ok: true };
}
