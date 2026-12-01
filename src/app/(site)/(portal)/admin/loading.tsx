import { PageLoading } from "@/components/page-loading";

/** Admin pages: the admin tabs stay put while the page's data loads. */
export default function Loading() {
  return <PageLoading rows={3} />;
}
