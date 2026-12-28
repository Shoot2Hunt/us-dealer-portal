import { requireCapability } from "@/lib/auth/session";
import { RecordListPage } from "../_ui/record-list-page";

export const metadata = { title: "Discount codes · Admin" };

export default async function DiscountCodesPage({ searchParams }: PageProps<"/admin/discount-codes">) {
  await requireCapability("content.edit");
  return (
    <RecordListPage collection="discountCodes" base="/admin/discount-codes" title="Discount codes" searchParams={searchParams}>
      Codes dealers type at checkout. They&apos;re never shown in the portal, so they only work for dealers you give them to.
    </RecordListPage>
  );
}
