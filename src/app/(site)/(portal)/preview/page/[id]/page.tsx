import { notFound } from "next/navigation";
import { getPageDraft } from "@/sanity/content";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { ContentPage } from "@/components/content-page";
import { ReloadButton } from "./reload-button";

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
      <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <span className="icon-[lucide--eye] h-5 w-5 shrink-0" aria-hidden="true" />
        <p className="min-w-0 flex-1">
          <span className="font-semibold">Preview.</span> This includes changes that aren&apos;t published yet. Only people who
          can edit content can open this link. {raw.slug && <>Once published it&apos;s at <span className="font-mono">/p/{raw.slug}</span>.</>}
        </p>
        <ReloadButton />
      </div>
      <ContentPage raw={raw} admin preview />
    </div>
  );
}
