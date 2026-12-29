import { notFound } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { contactMessages as def } from "@/lib/admin-data/defs";
import { getRecord } from "@/lib/admin-data/server";
import { replyAddress } from "@/lib/contact-inbox";
import { listReplies } from "@/lib/contact-replies";
import { BRANDING } from "@/lib/branding";
import { replySubject } from "@/lib/contact-reply-shared";
import { getSiteSettings } from "@/sanity/content";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";
import { ReplyBox } from "./reply-box";

export const metadata = { title: "Message · Admin" };

export default async function MessagePage({ params }: PageProps<"/admin/messages/[id]">) {
  const [, { id }] = await Promise.all([requireCapability("content.edit"), params]);
  const [record, replies, site] = await Promise.all([getRecord(def, id), listReplies(id), getSiteSettings()]);
  if (!record) notFound();
  return (
    <div className="space-y-5">
      <PageHead title={`Message #${String(record.number)} from ${String(record.name || record.email || "someone")}`} back={{ href: "/admin/messages", label: "All messages" }} />
      <RecordForm collection="contactMessages" id={id} initial={record} base="/admin/messages" heading="Internal Status and Notes">
        {typeof record.email === "string" && record.email && <ReplyBox id={id} to={record.email} subject={replySubject(record.topic)} answersTo={replyAddress(id) ? null : BRANDING.contactReplyTo || site.supportEmail} replies={replies} />}
      </RecordForm>
    </div>
  );
}
