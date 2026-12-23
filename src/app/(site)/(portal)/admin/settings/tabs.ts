import type { Capability } from "@/lib/auth/roles";

/** Admin → Settings tabs, in order, and who may open each (src/lib/auth/roles.ts). */
export const SETTINGS_TABS: { href: string; label: string; icon: string; cap: Capability }[] = [
  { href: "/admin/settings/sync", label: "Store sync", icon: "icon-[lucide--refresh-cw]", cap: "stores.sync" },
  { href: "/admin/settings/catalog", label: "Catalog", icon: "icon-[lucide--package]", cap: "settings.manage" },
  { href: "/admin/settings/payments", label: "Payments", icon: "icon-[lucide--credit-card]", cap: "payments.view" },
  { href: "/admin/settings/emails", label: "Email log", icon: "icon-[lucide--mail]", cap: "emails.view" },
  { href: "/admin/settings/errors", label: "Error log", icon: "icon-[lucide--triangle-alert]", cap: "logs.view" },
  { href: "/admin/settings/access", label: "Access log", icon: "icon-[lucide--log-in]", cap: "logs.view" },
];
