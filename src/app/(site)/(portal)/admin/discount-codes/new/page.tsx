import { requireCapability } from "@/lib/auth/session";
import { defaultValues, discountCodes as def } from "@/lib/admin-data/defs";
import { getRecord } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";
import { loadPickItems } from "../../promotions/load";

export const metadata = { title: "New discount code · Admin" };

/** A blank code, or a copy of another one (?from=<id>), which starts turned off and needs its own code. */
export default async function NewDiscountCodePage({ searchParams }: PageProps<"/admin/discount-codes/new">) {
  const [admin, { from }] = await Promise.all([requireCapability("content.edit"), searchParams]);
  const [items, source] = await Promise.all([loadPickItems(admin), typeof from === "string" ? getRecord(def, from) : null]);
  const initial = { ...defaultValues(def), ...(source ?? {}), ...(source ? { code: "", active: false } : {}) } as Record<string, unknown>;
  delete initial.id;
  delete initial.updatedAt;
  return (
    <div className="space-y-5">
      <PageHead title="New discount code" back={{ href: "/admin/discount-codes", label: "All discount codes" }} />
      <RecordForm collection="discountCodes" id={null} initial={initial} base="/admin/discount-codes" items={items} />
    </div>
  );
}
