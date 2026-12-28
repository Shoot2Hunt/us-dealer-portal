import { requireCapability } from "@/lib/auth/session";
import { PageHead } from "../_ui/page-head";
import { MediaLibrary } from "./media-library";

export const metadata = { title: "Media · Admin" };

export default async function MediaPage() {
  await requireCapability("content.edit");
  return (
    <div className="space-y-5">
      <PageHead title="Media">Every image uploaded for logos, banners and pages. Anyone who has an image&apos;s address can open it.</PageHead>
      <MediaLibrary />
    </div>
  );
}
