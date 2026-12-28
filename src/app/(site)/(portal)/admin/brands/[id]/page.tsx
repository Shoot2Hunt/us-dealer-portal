import { EditContentPage } from "../../_ui/content-record-page";

export const metadata = { title: "Edit brand · Admin" };

export default function EditBrandPage({ params }: PageProps<"/admin/brands/[id]">) {
  return <EditContentPage collection="brand" base="/admin/brands" params={params} />;
}
