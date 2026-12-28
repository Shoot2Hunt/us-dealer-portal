import { notFound } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { COLLECTIONS, defaultValues, type CollectionDef, type Values } from "@/lib/admin-data/defs";
import { getRecord } from "@/lib/admin-data/server";
import { PageHead } from "./page-head";
import { RecordForm } from "./record-form";

type Props = { collection: "page" | "post" | "announcement" | "brand"; base: string };

/** Edit one page, blog post, announcement or brand. */
export async function EditContentPage({ collection, base, params }: Props & { params: Promise<{ id: string }> }) {
  const [, { id }] = await Promise.all([requireCapability("content.edit"), params]);
  const def: CollectionDef = COLLECTIONS[collection];
  const key = decodeURIComponent(id);
  const record = await getRecord(def, key);
  if (!record) notFound();
  return (
    <div className="space-y-5">
      <PageHead title={`Edit ${def.singular.toLowerCase()}`} addHref={def.canDuplicate ? `${base}/new` : undefined} back={{ href: base, label: `All ${def.title.toLowerCase()}` }} />
      <RecordForm key={key} collection={collection} id={key} initial={record} base={base} />
    </div>
  );
}

/** A blank one, or a copy of another (?from=<id>). A copy starts out of dealers' sight. */
export async function NewContentPage({ collection, base, searchParams }: Props & { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const [, sp] = await Promise.all([requireCapability("content.edit"), searchParams]);
  const def: CollectionDef = COLLECTIONS[collection];
  const source = def.canDuplicate && typeof sp?.from === "string" ? await getRecord(def, sp.from) : null;
  const initial: Values = { ...defaultValues(def), ...source };
  if (source) Object.assign(initial, { title: `${String(source.title ?? "")} (copy)` }, def.drafts ? { slug: source.slug ? `${String(source.slug)}-copy` : null } : { active: false }, collection === "page" ? { showInNav: false, showInFooter: false } : collection === "post" ? { publishedAt: null } : {});
  for (const k of ["id", "updatedAt", "createdAt", "published", "draft"]) delete initial[k];
  return (
    <div className="space-y-5">
      <PageHead title={`New ${def.singular.toLowerCase()}`} back={{ href: base, label: `All ${def.title.toLowerCase()}` }} />
      <RecordForm collection={collection} id={null} initial={initial} base={base} />
    </div>
  );
}
