import { redirect } from "next/navigation";

/** Moved to /admin/settings/sync (Admin → Settings). Keeps old links working. */
export default function MovedPage() {
  redirect("/admin/settings/sync");
}
