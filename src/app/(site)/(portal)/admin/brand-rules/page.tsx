import { requireCapability } from "@/lib/auth/session";
import { brandRules as def } from "@/lib/admin-data/defs";
import { getRecord } from "@/lib/admin-data/server";
import { PageHead } from "../_ui/page-head";
import { RecordForm } from "../_ui/record-form";
import { loadPickItems } from "../promotions/load";

export const metadata = { title: "Brand rules · Admin" };

/** Default dealer discount, SOT categories and shipping restrictions: one form per brand. */
export default async function BrandRulesPage() {
  const admin = await requireCapability("content.edit");
  const brands = def.fixedIds ?? [];
  const [items, records] = await Promise.all([loadPickItems(admin), Promise.all(brands.map((b) => getRecord(def, b.id)))]);
  const categories = [...new Set(items.flatMap((i) => i.categories))].sort();
  return (
    <div className="space-y-5">
      <PageHead title="Brand rules">The default dealer discount, which categories need an SOT, and where products can&apos;t ship. These apply to every order.</PageHead>
      {brands.map((b, i) => <RecordForm key={b.id} collection="brandRules" id={b.id} initial={records[i]!} categories={categories} heading={b.title} />)}
    </div>
  );
}
