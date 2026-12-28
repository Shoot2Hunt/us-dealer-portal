import { notFound } from "next/navigation";
import { getPostDraft } from "@/sanity/content";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { BlogPost } from "@/components/blog-post";
import { PreviewBar } from "../../preview-bar";

export const metadata = { title: "Post preview", robots: { index: false, follow: false } };

/** A blog post with its unpublished edits. Anyone who can't edit content gets a 404, so drafts never leak. */
export default async function PostPreview({ params }: PageProps<"/preview/post/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  if (!can(user, "content.edit")) notFound();
  const post = await getPostDraft(decodeURIComponent(id));
  if (!post) notFound();
  return (
    <div className="space-y-6">
      <PreviewBar path={post.slug && `/blog/${post.slug}`} />
      <BlogPost post={post} />
    </div>
  );
}
