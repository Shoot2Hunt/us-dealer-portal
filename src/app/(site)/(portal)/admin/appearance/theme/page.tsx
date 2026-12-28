import { requireCapability } from "@/lib/auth/session";
import { themeSettings as def } from "@/lib/admin-data/content-defs";
import { getSettingsForStudio } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Theme · Admin" };

export default async function ThemePage() {
  await requireCapability("content.edit");
  return (
    <div className="space-y-5">
      <PageHead title="Theme">Colors, fonts and corners across the whole portal.</PageHead>
      <RecordForm collection="themeSettings" initial={await getSettingsForStudio(def)} />
    </div>
  );
}
