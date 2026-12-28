import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";
import { getPost } from "@/sanity/content";
import { BlogPost } from "@/components/blog-post";

export async function generateMetadata({ params }: PageProps<"/blog/[slug]">): Promise<Metadata> {
  const post = await getPost((await params).slug);
  return post ? { title: post.title, description: post.summary } : {};
}

export default async function BlogPostPage({ params }: PageProps<"/blog/[slug]">) {
  const [user, { slug }] = await Promise.all([requireUser(), params]);
  const post = await getPost(slug);
  if (!post) notFound();
  return <BlogPost post={post} editHref={can(user, "content.edit") ? `/admin/blog/${encodeURIComponent(post.id)}` : undefined} />;
}
