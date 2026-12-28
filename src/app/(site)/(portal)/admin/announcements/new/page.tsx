import { NewContentPage } from "../../_ui/content-record-page";

export const metadata = { title: "New announcement · Admin" };

export default function NewAnnouncementPage({ searchParams }: PageProps<"/admin/announcements/new">) {
  return <NewContentPage collection="announcement" base="/admin/announcements" searchParams={searchParams} />;
}
