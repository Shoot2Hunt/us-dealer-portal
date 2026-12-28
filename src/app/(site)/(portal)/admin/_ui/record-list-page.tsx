import { COLLECTIONS, type CollectionKey, type Values } from "@/lib/admin-data/defs";
import { listPage, parseListQuery } from "@/lib/admin-data/list-view";
import { listRecords } from "@/lib/admin-data/server";
import { countTrash } from "@/lib/trash";
import { PageHead } from "./page-head";
import { RecordList } from "./record-list";

/** An admin list page: title, "Add new", and the table. The page itself checks who may open it. */
export async function RecordListPage({ collection, base, title, canAdd = true, searchParams, prepare, children }: { collection: CollectionKey; base: string; title: string; canAdd?: boolean; searchParams: Promise<Record<string, string | string[] | undefined>>; /** Adds to or reorders the records before they're filtered and paged. */ prepare?: (records: Values[]) => Promise<Values[]>; children?: React.ReactNode }) {
  const def = COLLECTIONS[collection];
  const [records, trash, sp] = await Promise.all([listRecords(def).then((r) => prepare?.(r) ?? r), countTrash(collection).catch(() => 0), searchParams]);
  return (
    <div className="space-y-5">
      <PageHead title={title} addHref={canAdd && "canCreate" in def && def.canCreate ? `${base}/new` : undefined}>{children}</PageHead>
      <RecordList collection={collection} base={base} list={listPage(def, records, parseListQuery(sp))} trash={trash} />
    </div>
  );
}
