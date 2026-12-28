import { requireCapability } from "@/lib/auth/session";
import { paymentSettings as def } from "@/lib/admin-data/defs";
import { getSettingsForStudio } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Payment options · Admin" };

export default async function PaymentOptionsPage() {
  await requireCapability("settings.manage");
  return (
    <div className="space-y-5">
      <PageHead title="Payment options">How dealers can pay, the card fee, and when invoices are due.</PageHead>
      {/* Saved keys arrive as "saved or not", never as their value. */}
      <RecordForm collection="paymentSettings" initial={await getSettingsForStudio(def)} />
    </div>
  );
}
