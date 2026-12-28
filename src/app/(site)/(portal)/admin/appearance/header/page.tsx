import { requireCapability } from "@/lib/auth/session";
import { headerSettings as def } from "@/lib/admin-data/content-defs";
import { linkablePages } from "@/lib/admin-data/content-records";
import { getSettingsForStudio } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Header · Admin" };

export default async function HeaderPage() {
  await requireCapability("content.edit");
  const [initial, pages] = await Promise.all([getSettingsForStudio(def), linkablePages()]);
  return (
    <div className="space-y-5">
      <PageHead title="Header">The menu, and the bars above and below it.</PageHead>
      <RecordForm collection="headerSettings" initial={initial} pages={pages} />
    </div>
  );
}
