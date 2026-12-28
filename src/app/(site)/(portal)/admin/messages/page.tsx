import { requireCapability } from "@/lib/auth/session";
import { withLatestReply } from "@/lib/contact-inbox";
import { RecordListPage } from "../_ui/record-list-page";

export const metadata = { title: "Messages · Admin" };

export default async function MessagesPage({ searchParams }: PageProps<"/admin/messages">) {
  await requireCapability("content.edit");
  return (
    <RecordListPage collection="contactMessages" base="/admin/messages" title="Messages" searchParams={searchParams} prepare={withLatestReply}>
      What people sent from the contact form. The latest messages and replies come first.
    </RecordListPage>
  );
}
