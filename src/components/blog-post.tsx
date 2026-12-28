import Link from "next/link";
import type { Post, PostCard as Card } from "@/sanity/content";
import { BUSINESS_TZ } from "@/lib/invoice-math";
import { PageContent, preparePage } from "@/components/page-content";

function Byline({ post, className = "" }: { post: Pick<Card, "publishedAt" | "author">; className?: string }) {
  return (
    <p className={`text-sm text-muted ${className}`}>
      <time dateTime={post.publishedAt}>{new Date(post.publishedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: BUSINESS_TZ })}</time>
      {post.author && <> · {post.author}</>}
    </p>
  );
}

/** One post on the Blog page. The whole card is clickable: the title's link stretches over it. */
export function PostCard({ post }: { post: Card }) {
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-lg">
      <div className="aspect-video overflow-hidden bg-linear-to-br from-ink via-ink-soft to-header-end">
        {post.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${post.coverUrl}?w=800&auto=format`} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <span className="icon-[lucide--newspaper] h-14 w-14 text-white/20" aria-hidden="true" />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-5">
        <Byline post={post} />
        <h2 className="text-xl font-bold wrap-break-word">
          <Link href={`/blog/${post.slug}`} className="after:absolute after:inset-0 after:content-[''] group-hover:text-accent">{post.title}</Link>
        </h2>
        {post.summary && <p className="line-clamp-3 text-sm text-muted">{post.summary}</p>}
      </div>
    </article>
  );
}

/** A whole post, shared by /blog/<slug> and the draft preview. `editHref`: only for people who can edit it. */
export function BlogPost({ post, editHref }: { post: Post; editHref?: string }) {
  const content = preparePage(post);
  return (
    <article className="space-y-6">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/blog" className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
            <span className="icon-[lucide--arrow-left] h-4 w-4" aria-hidden="true" /> All posts
          </Link>
          {editHref && (
            <Link href={editHref} className="btn-ghost inline-flex items-center gap-1.5 text-sm">
              <span className="icon-[lucide--pencil] h-4 w-4" aria-hidden="true" /> Edit post
            </Link>
          )}
        </div>
        <h1 className="text-3xl font-bold wrap-break-word">{post.title || "Untitled post"}</h1>
        <Byline post={post} />
        {post.summary && <p className="whitespace-pre-line text-lg text-muted">{post.summary}</p>}
      </header>
      {post.coverUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`${post.coverUrl}?w=1600&auto=format`} alt="" className="max-h-[30rem] w-full rounded-xl object-cover" />
      )}
      {content.filled ? <PageContent page={content} /> : <p className="rounded-md bg-panel px-4 py-3 text-muted">Nothing here yet. Check back soon.</p>}
    </article>
  );
}
