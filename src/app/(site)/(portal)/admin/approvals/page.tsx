import { redirect } from "next/navigation";

/** Order approvals moved to Orders → Approvals. Keeps old links (and their ?done= / ?problem= results) working. */
export default async function ApprovalsPage({ searchParams }: PageProps<"/admin/approvals">) {
  const sp = await searchParams;
  const q = new URLSearchParams({ tab: "approvals" });
  for (const key of ["done", "problem"]) {
    const v = sp[key];
    for (const x of Array.isArray(v) ? v : v ? [v] : []) q.append(key, x);
  }
  redirect(`/admin/orders?${q}`);
}
