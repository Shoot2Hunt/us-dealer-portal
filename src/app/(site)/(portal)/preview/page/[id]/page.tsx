import { notFound } from "next/navigation";
import { getPageDraft } from "@/sanity/content";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { ContentPage } from "@/components/content-page";
import { PreviewBar } from "../../preview-bar";

export const metadata = { title: "Page preview", robots: { index: false, follow: false } };

/**
 * Studio's Preview button: the page with its unpublished edits, as dealers would see it once published.
 * Only for people who can edit content; anyone else gets a 404, so drafts never leak.
 */
export default async function PagePreview({ params }: PageProps<"/preview/page/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  if (!can(user, "content.edit")) notFound();
  const raw = await getPageDraft(decodeURIComponent(id));
  if (!raw) notFound();

  return (
    <div className="space-y-6">
      <PreviewBar path={raw.slug && `/p/${raw.slug}`} />
      <ContentPage raw={raw} admin preview />
    </div>
  );
}
