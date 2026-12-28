import { requireCapability } from "@/lib/auth/session";
import { footerSettings as def } from "@/lib/admin-data/content-defs";
import { getSettingsForStudio } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Footer · Admin" };

export default async function FooterPage() {
  await requireCapability("content.edit");
  return (
    <div className="space-y-5">
      <PageHead title="Footer">The links and text at the bottom of every page.</PageHead>
      <RecordForm collection="footerSettings" initial={await getSettingsForStudio(def)} />
    </div>
  );
}
