import { requireCapability } from "@/lib/auth/session";
import { pluginSettings as def } from "@/lib/admin-data/defs";
import { getSettingsForStudio } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Site & maintenance · Admin" };

export default async function SiteSettingsPage() {
  await requireCapability("settings.manage");
  return (
    <div className="space-y-5">
      <PageHead title="Site & maintenance">Analytics, the cookie banner and maintenance mode.</PageHead>
      {/* Saved keys arrive as "saved or not", never as their value. */}
      <RecordForm collection="pluginSettings" initial={await getSettingsForStudio(def)} />
    </div>
  );
}
