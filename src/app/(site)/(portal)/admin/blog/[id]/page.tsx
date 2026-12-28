import { EditContentPage } from "../../_ui/content-record-page";

export const metadata = { title: "Edit blog post · Admin" };

export default function EditBlogPostPage({ params }: PageProps<"/admin/blog/[id]">) {
  return <EditContentPage collection="post" base="/admin/blog" params={params} />;
}
