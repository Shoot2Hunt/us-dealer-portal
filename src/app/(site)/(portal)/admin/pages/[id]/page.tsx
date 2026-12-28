import { EditContentPage } from "../../_ui/content-record-page";

export const metadata = { title: "Edit page · Admin" };

export default function EditPagePage({ params }: PageProps<"/admin/pages/[id]">) {
  return <EditContentPage collection="page" base="/admin/pages" params={params} />;
}
