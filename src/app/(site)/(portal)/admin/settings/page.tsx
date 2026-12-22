import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { SETTINGS_TABS } from "./tabs";

/** /admin/settings opens the first tab this role can use. */
export default async function SettingsPage() {
  const admin = await requireAdmin();
  const first = SETTINGS_TABS.find((t) => can(admin, t.cap));
  redirect(first?.href ?? "/admin");
}
