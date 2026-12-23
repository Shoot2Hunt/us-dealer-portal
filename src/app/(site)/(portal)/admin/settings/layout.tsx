import { requireAdmin } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { NavLink } from "@/components/nav-link";
import { SETTINGS_TABS } from "./tabs";

const tab =
  "-mb-px inline-flex items-center gap-1.5 border-b-2 border-transparent px-4 py-2 text-sm font-medium text-muted hover:text-current aria-[current=page]:border-accent aria-[current=page]:text-accent";

/** Admin → Settings: Store sync, Payments and the logs as tabs (each page still checks its own capability). */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const tabs = SETTINGS_TABS.filter((t) => can(admin, t.cap));
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <nav className="flex flex-wrap gap-1 border-b border-line" aria-label="Settings">
        {tabs.map((t) => (
          <NavLink key={t.href} href={t.href} className={`${tab} whitespace-nowrap`}>
            <span className={`${t.icon} h-4 w-4`} aria-hidden="true" /> {t.label}
          </NavLink>
        ))}
      </nav>
      {children}
    </div>
  );
}
