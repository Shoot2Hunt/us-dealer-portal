import { redirect } from "next/navigation";

/** Now a tab of Appearance → Menu. */
export default function FooterPage() {
  redirect("/admin/appearance/menu?tab=footer");
}
