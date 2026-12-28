import { requireCapability } from "@/lib/auth/session";
import { RecordListPage } from "../_ui/record-list-page";

export const metadata = { title: "Pages · Admin" };

export default async function PagesPage({ searchParams }: PageProps<"/admin/pages">) {
  await requireCapability("content.edit");
  return (
    <RecordListPage collection="page" base="/admin/pages" title="Pages" searchParams={searchParams}>
      Pages at their own address, such as an FAQ or shipping policy. Dealers see one once it&apos;s published.
    </RecordListPage>
  );
}
