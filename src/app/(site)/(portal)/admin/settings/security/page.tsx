import { requireCapability } from "@/lib/auth/session";
import { securitySettings as def } from "@/lib/admin-data/defs";
import { getSettingsForStudio } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Security · Admin" };

export default async function SecuritySettingsPage() {
  await requireCapability("settings.manage");
  return (
    <div className="space-y-5">
      <PageHead title="Security">Two-step verification, sign-in limits, passwords and bot protection.</PageHead>
      {/* Saved keys arrive as "saved or not", never as their value. */}
      <RecordForm collection="securitySettings" initial={await getSettingsForStudio(def)} />
    </div>
  );
}
