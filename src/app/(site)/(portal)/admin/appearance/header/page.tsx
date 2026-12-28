import { redirect } from "next/navigation";

/** Now a tab of Appearance → Menu. */
export default function HeaderPage() {
  redirect("/admin/appearance/menu");
}
