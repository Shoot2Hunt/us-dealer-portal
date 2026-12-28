import Link from "next/link";
import { requireCapability } from "@/lib/auth/session";
import { RecordListPage } from "../_ui/record-list-page";

export const metadata = { title: "Prices & visibility · Admin" };

export default async function ProductSettingsPage({ searchParams }: PageProps<"/admin/product-settings">) {
  await requireCapability("content.edit");
  return (
    <RecordListPage collection="productSettings" base="/admin/product-settings" title="Prices & visibility" searchParams={searchParams}>
      Products with their own dealer price, or that are featured or hidden. Everything else uses the regular dealer price from <Link href="/admin/brand-rules" className="text-accent hover:underline">Brand rules</Link>.
    </RecordListPage>
  );
}
