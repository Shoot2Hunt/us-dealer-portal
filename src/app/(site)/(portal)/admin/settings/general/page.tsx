import { requireCapability } from "@/lib/auth/session";
import { siteSettings as def } from "@/lib/admin-data/content-defs";
import { getSettingsForStudio } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "General settings · Admin" };

export default async function GeneralPage() {
  await requireCapability("content.edit");
  return (
    <div className="space-y-5">
      <PageHead title="General settings">The portal&apos;s name, logo, support contacts and messages.</PageHead>
      <RecordForm collection="siteSettings" initial={await getSettingsForStudio(def)} />
    </div>
  );
}
