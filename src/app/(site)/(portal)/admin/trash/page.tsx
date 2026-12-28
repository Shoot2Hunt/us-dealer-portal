import { requireCapability } from "@/lib/auth/session";
import { getCollection } from "@/lib/admin-data/defs";
import { paginate, parseListQuery } from "@/lib/admin-data/list-view";
import { listTrash } from "@/lib/trash";
import { TRASH_DAYS } from "@/lib/trash-shared";
import { PageHead } from "../_ui/page-head";
import { TrashList } from "./trash-list";

export const metadata = { title: "Trash · Admin" };

/** Kept in Studio, not in the portal's own database. */
const STUDIO_KINDS: Record<string, { one: string; many: string }> = {
  page: { one: "Page", many: "Pages" },
  announcement: { one: "Announcement", many: "Announcements" },
  brand: { one: "Brand", many: "Brands" },
};
const kindName = (kind: string) => {
  const def = getCollection(kind);
  return def ? { one: def.singular, many: def.title } : (STUDIO_KINDS[kind] ?? { one: kind, many: kind });
};

/** Everything deleted in the last 30 days, here or in Studio. */
export default async function TrashPage({ searchParams }: PageProps<"/admin/trash">) {
  const [, sp, all] = await Promise.all([requireCapability("content.edit"), searchParams, listTrash()]);
  const { page } = parseListQuery(sp);
  const counts = new Map<string, number>();
  for (const i of all) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
  const kind = typeof sp.kind === "string" && counts.has(sp.kind) ? sp.kind : "";
  const list = paginate(kind ? all.filter((i) => i.kind === kind) : all, page, 50);
  return (
    <div className="space-y-5">
      <PageHead title="Trash">Deleted items stay here for {TRASH_DAYS} days, then they&apos;re removed for good. Restoring puts an item back exactly as it was.</PageHead>
      <TrashList
        kind={kind}
        // Restoring happens on the server: the deleted contents stay there.
        list={{ ...list, rows: list.rows.map((i) => ({ id: i.id, title: i.title, kind: kindName(i.kind).one, deletedAt: i.deletedAt, deletedBy: i.deletedByEmail, expiresAt: i.expiresAt })) }}
        counts={[{ id: "", title: "All", n: all.length }, ...[...counts].map(([id, n]) => ({ id, title: kindName(id).many, n }))]}
      />
    </div>
  );
}
