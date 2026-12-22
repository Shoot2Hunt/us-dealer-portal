import { redirect } from "next/navigation";

/** Access requests moved to Dealers & admins → Access requests. Keeps old links (and their ?done= / ?problem= result) working. */
export default async function AdminRequestsPage({ searchParams }: PageProps<"/admin/requests">) {
  const sp = await searchParams;
  const q = new URLSearchParams({ tab: "requests" });
  for (const key of ["done", "problem"]) {
    const v = sp[key];
    const first = Array.isArray(v) ? v[0] : v;
    if (first) q.set(key, first);
  }
  redirect(`/admin/dealers?${q}`);
}
