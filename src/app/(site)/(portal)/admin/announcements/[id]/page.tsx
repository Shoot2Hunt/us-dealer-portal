import { EditContentPage } from "../../_ui/content-record-page";

export const metadata = { title: "Edit announcement · Admin" };

export default function EditAnnouncementPage({ params }: PageProps<"/admin/announcements/[id]">) {
  return <EditContentPage collection="announcement" base="/admin/announcements" params={params} />;
}
