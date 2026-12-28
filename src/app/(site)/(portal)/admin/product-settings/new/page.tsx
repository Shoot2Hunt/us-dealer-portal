import { requireCapability } from "@/lib/auth/session";
import { defaultValues, productSettings as def } from "@/lib/admin-data/defs";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "New product setting · Admin" };

export default async function NewProductSettingPage() {
  await requireCapability("content.edit");
  return (
    <div className="space-y-5">
      <PageHead title="New product setting" back={{ href: "/admin/product-settings", label: "Prices & visibility" }} />
      <RecordForm collection="productSettings" id={null} initial={defaultValues(def)} base="/admin/product-settings" />
    </div>
  );
}
