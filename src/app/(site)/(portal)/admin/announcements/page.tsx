import { requireCapability } from "@/lib/auth/session";
import { RecordListPage } from "../_ui/record-list-page";

export const metadata = { title: "Announcements · Admin" };

export default async function AnnouncementsPage({ searchParams }: PageProps<"/admin/announcements">) {
  await requireCapability("content.edit");
  return (
    <RecordListPage collection="announcement" base="/admin/announcements" title="Announcements" searchParams={searchParams}>
      Bars across the top of every portal page. Dealers can close one; editing it shows it to them again.
    </RecordListPage>
  );
}
