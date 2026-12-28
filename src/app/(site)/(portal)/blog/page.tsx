import Link from "next/link";
import { notFound } from "next/navigation";
import { can } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { getPosts } from "@/sanity/content";
import { PostCard } from "@/components/blog-post";

export const metadata = { title: "Blog" };

const PER_PAGE = 12;
const href = (page: number) => (page > 1 ? `/blog?page=${page}` : "/blog");

/** Posts written at /admin/blog, newest first. */
export default async function BlogPage({ searchParams }: PageProps<"/blog">) {
  const [user, sp] = await Promise.all([requireUser(), searchParams]);
  const page = Math.min(1000, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const { posts, total } = await getPosts(page, PER_PAGE);
  if (!posts.length && total) notFound();
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-3xl font-bold">
            <span className="icon-[lucide--newspaper] h-8 w-8 text-accent" aria-hidden="true" /> Blog
          </h1>
          <p className="mt-1 text-sm text-muted">News and articles for dealers.</p>
        </div>
        {can(user, "content.edit") && (
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/blog" className="btn-ghost">Manage posts</Link>
            <Link href="/admin/blog/new" className="btn-accent">
              <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> New Post
            </Link>
          </div>
        )}
      </div>

      {posts.length ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {posts.map((p) => <PostCard key={p.id} post={p} />)}
        </div>
      ) : (
        <div className="card flex flex-col items-center gap-3 py-12 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent">
            <span className="icon-[lucide--newspaper] h-8 w-8" aria-hidden="true" />
          </span>
          <p className="font-display text-lg font-semibold">No posts yet</p>
          <p className="text-sm text-muted">Check back soon.</p>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Blog pages" className="flex items-center justify-between gap-3 text-sm">
          <span>{page > 1 && <Link className="btn-ghost" href={href(page - 1)}>← Newer</Link>}</span>
          <span className="text-muted">Page {page} of {pages}</span>
          <span>{page < pages && <Link className="btn-ghost" href={href(page + 1)}>Older →</Link>}</span>
        </nav>
      )}
    </div>
  );
}
