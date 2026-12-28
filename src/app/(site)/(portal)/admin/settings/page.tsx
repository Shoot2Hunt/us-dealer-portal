import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { SETTINGS_PAGES } from "@/lib/admin-menu";

/** /admin/settings opens the first settings page this role can use. */
export default async function SettingsPage() {
  const admin = await requireAdmin();
  redirect(SETTINGS_PAGES.find((p) => can(admin, p.cap))?.href ?? "/admin");
}
