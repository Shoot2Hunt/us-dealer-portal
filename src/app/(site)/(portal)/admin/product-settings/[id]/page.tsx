import { notFound } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { productSettings as def } from "@/lib/admin-data/defs";
import { getRecord } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Edit product setting · Admin" };

export default async function EditProductSettingPage({ params }: PageProps<"/admin/product-settings/[id]">) {
  const [, { id }] = await Promise.all([requireCapability("content.edit"), params]);
  const record = await getRecord(def, id);
  if (!record) notFound();
  return (
    <div className="space-y-5">
      <PageHead title="Edit product setting" addHref="/admin/product-settings/new" back={{ href: "/admin/product-settings", label: "Prices & visibility" }} />
      <RecordForm collection="productSettings" id={id} initial={record} base="/admin/product-settings" />
    </div>
  );
}
