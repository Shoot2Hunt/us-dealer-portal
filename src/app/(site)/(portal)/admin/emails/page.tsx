import { redirect } from "next/navigation";

/** Moved to /admin/settings/emails (Admin → Settings). Keeps old links, and their ?status=, working. */
export default async function MovedPage({ searchParams }: PageProps<"/admin/emails">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" ? sp.status : "";
  redirect(status ? `/admin/settings/emails?${new URLSearchParams({ status })}` : "/admin/settings/emails");
}
