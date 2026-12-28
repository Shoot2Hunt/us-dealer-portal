import { NewContentPage } from "../../_ui/content-record-page";

export const metadata = { title: "New page · Admin" };

export default function NewPagePage({ searchParams }: PageProps<"/admin/pages/new">) {
  return <NewContentPage collection="page" base="/admin/pages" searchParams={searchParams} />;
}
