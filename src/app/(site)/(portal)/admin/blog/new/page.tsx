import { NewContentPage } from "../../_ui/content-record-page";

export const metadata = { title: "New blog post · Admin" };

export default function NewBlogPostPage({ searchParams }: PageProps<"/admin/blog/new">) {
  return <NewContentPage collection="post" base="/admin/blog" searchParams={searchParams} />;
}
