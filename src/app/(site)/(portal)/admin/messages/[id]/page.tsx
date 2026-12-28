import { notFound } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { contactMessages as def } from "@/lib/admin-data/defs";
import { getRecord } from "@/lib/admin-data/server";
import { PageHead } from "../../_ui/page-head";
import { RecordForm } from "../../_ui/record-form";

export const metadata = { title: "Message · Admin" };

export default async function MessagePage({ params }: PageProps<"/admin/messages/[id]">) {
  const [, { id }] = await Promise.all([requireCapability("content.edit"), params]);
  const record = await getRecord(def, id);
  if (!record) notFound();
  return (
    <div className="space-y-5">
      <PageHead title={`Message from ${String(record.name || record.email || "someone")}`} back={{ href: "/admin/messages", label: "All messages" }} />
      <RecordForm collection="contactMessages" id={id} initial={record} base="/admin/messages" heading="Status and notes" />
    </div>
  );
}
