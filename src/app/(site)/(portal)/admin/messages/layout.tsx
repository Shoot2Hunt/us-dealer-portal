import { requireCapability } from "@/lib/auth/session";
import { latestReply } from "@/lib/contact-inbox";
import { ReplyWatcher } from "./reply-watcher";

export default async function MessagesLayout({ children }: { children: React.ReactNode }) {
  await requireCapability("content.edit");
  const latest = await latestReply().catch(() => null);
  return (
    <>
      <ReplyWatcher seen={latest?.id ?? 0} />
      {children}
    </>
  );
}
