import { redirect } from "next/navigation";

/** Moved to /admin/settings/payments (Admin → Settings). Keeps old links working. */
export default function MovedPage() {
  redirect("/admin/settings/payments");
}
