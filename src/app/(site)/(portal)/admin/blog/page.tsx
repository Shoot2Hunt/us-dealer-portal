import Link from "next/link";
import { requireCapability } from "@/lib/auth/session";
import { RecordListPage } from "../_ui/record-list-page";

export const metadata = { title: "Blog · Admin" };

export default async function BlogPostsPage({ searchParams }: PageProps<"/admin/blog">) {
  await requireCapability("content.edit");
  return (
    <RecordListPage collection="post" base="/admin/blog" title="Blog" searchParams={searchParams}>
      News and articles for dealers, on the <Link href="/blog" className="text-accent hover:underline">Blog page</Link>. Dealers see a post once it&apos;s published.
    </RecordListPage>
  );
}
