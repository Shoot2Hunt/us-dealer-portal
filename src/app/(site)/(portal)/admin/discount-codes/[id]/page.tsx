import { notFound } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { discountCodes as def } from "@/lib/admin-data/defs";
import { getRecord } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";
import { loadPickItems } from "../../promotions/load";

export const metadata = { title: "Edit discount code · Admin" };

export default async function EditDiscountCodePage({ params }: PageProps<"/admin/discount-codes/[id]">) {
  const [admin, { id }] = await Promise.all([requireCapability("content.edit"), params]);
  const [items, record] = await Promise.all([loadPickItems(admin), getRecord(def, id)]);
  if (!record) notFound();
  return (
    <div className="space-y-5">
      <PageHead title="Edit discount code" addHref="/admin/discount-codes/new" back={{ href: "/admin/discount-codes", label: "All discount codes" }} />
      <RecordForm collection="discountCodes" id={id} initial={record} base="/admin/discount-codes" items={items} />
    </div>
  );
}
