import { NewContentPage } from "../../_ui/content-record-page";

export const metadata = { title: "New brand · Admin" };

export default function NewBrandPage({ searchParams }: PageProps<"/admin/brands/new">) {
  return <NewContentPage collection="brand" base="/admin/brands" searchParams={searchParams} />;
}
