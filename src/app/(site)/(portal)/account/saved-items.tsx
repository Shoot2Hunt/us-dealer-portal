import Link from "next/link";
import { count, eq } from "drizzle-orm";
import { db, savedItems, type User } from "@/lib/db";
import { getLists, listSavedItems } from "@/lib/saved-items";
import { SavedListView } from "./saved-list-view";
import { ListMenu, NewListButton } from "./saved-list-tools";

/**
 * Account → Wishlists, laid out like a wish list page: the dealer's lists down the left (the
 * default "My wishlist" first), and the open list on the right with search, filter, sort and
 * a row per item.
 */
export async function SavedItems({ user, listParam }: { user: User; listParam?: string }) {
  const [lists, counts] = await Promise.all([
    getLists(user.id),
    db().select({ listId: savedItems.listId, n: count() }).from(savedItems).where(eq(savedItems.userId, user.id)).groupBy(savedItems.listId),
  ]);
  const list = lists.find((l) => String(l.id) === listParam) ?? lists[0]!;
  const rows = await listSavedItems(user, list.id);
  const countOf = (id: number) => counts.find((c) => c.listId === id)?.n ?? 0;

  return (
    <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="Your wishlists" className="md:border-r md:border-line md:pr-4">
        <ul className="flex gap-1 overflow-x-auto pb-2 md:flex-col md:overflow-visible md:pb-0">
          {lists.map((l) => (
            <li key={l.id} className="shrink-0">
              <Link
                href={`/account?tab=saved${l.id ? `&list=${l.id}` : ""}`}
                aria-current={l.id === list.id ? "page" : undefined}
                className="flex items-start justify-between gap-3 rounded-md px-3 py-2.5 text-sm transition-colors hover:bg-panel aria-[current=page]:bg-panel aria-[current=page]:font-semibold"
              >
                <span className="min-w-0">
                  <span className="block truncate">{l.name}</span>
                  {l.id === 0 && <span className="block text-xs font-normal text-muted">Default wishlist</span>}
                </span>
                <span className="text-xs font-normal text-muted">{countOf(l.id)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-2 md:border-t md:border-line md:pt-3">
          <NewListButton />
        </div>
      </nav>

      <section className="min-w-0 space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <h3 className="text-xl font-semibold">{list.name}</h3>
            <p className="text-sm text-muted">
              {countOf(list.id)} item{countOf(list.id) === 1 ? "" : "s"}
              {list.id === 0 && " · Default wishlist"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/inventory" className="inline-flex items-center gap-1.5 rounded-full border border-line px-4 py-1.5 text-sm font-medium hover:bg-panel">
              Add item
            </Link>
            {list.id !== 0 && <ListMenu list={list} />}
          </div>
        </header>

        <SavedListView
          listId={list.id}
          lists={lists}
          rows={rows.map((r) => ({ ...r, savedAt: r.savedAt.toISOString() }))}
        />
      </section>
    </div>
  );
}
