import { requireCapability } from "@/lib/auth/session";
import { brand as def } from "@/lib/admin-data/content-defs";
import { listRecords } from "@/lib/admin-data/server";
import { BRANDS } from "@/lib/brands";
import { RecordListPage } from "../_ui/record-list-page";

export const metadata = { title: "Brands · Admin" };

export default async function BrandsPage({ searchParams }: PageProps<"/admin/brands">) {
  await requireCapability("content.edit");
  // One brand per store: nothing to add once each has its own.
  const have = new Set((await listRecords(def)).map((b) => b.storeKey));
  return (
    <RecordListPage collection="brand" base="/admin/brands" title="Brands" canAdd={BRANDS.some((b) => !have.has(b.key))} searchParams={searchParams}>
      The name, logo and color dealers see for each brand. Dealer discounts and shipping limits are under Brand rules.
    </RecordListPage>
  );
}
