import Link from "next/link";
import type { User } from "@/lib/db";
import { logout } from "@/app/(site)/(auth)/actions";
import { can, isAdminRole } from "@/lib/auth/roles";
import { ThemeToggle } from "@/components/theme";

/**
 * The account icon in the header. Hover (or tap/Tab to focus) opens a menu
 * with account, security and sign-out. Pure CSS, so it works before JS loads.
 */
export function UserMenu({ user, twoFactorOn }: { user: User; twoFactorOn: boolean }) {
  const item = "flex items-center gap-2.5 px-4 py-2 transition-colors hover:bg-accent-soft hover:text-accent-dark focus:bg-accent-soft focus:outline-none";
  const icon = "h-4 w-4 shrink-0 opacity-70";
  return (
    <div className="group relative">
      <button type="button" className="header-icon group-focus-within:bg-white/10" aria-haspopup="menu" title={user.company ?? user.name}>
        <span className="icon-[lucide--user] h-5 w-5" aria-hidden="true" />
        <span className="sr-only">Account: {user.company ?? user.name}</span>
      </button>
      {/* pt-2 bridges the gap so the menu doesn't close as the pointer moves onto it */}
      <div className="invisible absolute right-0 top-full z-50 w-64 origin-top-right translate-y-1 scale-95 pt-2 text-fg opacity-0 transition duration-150 ease-out group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:scale-100 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:scale-100 group-hover:opacity-100">
        <div role="menu" className="overflow-hidden rounded-lg border border-line bg-surface text-sm shadow-lg">
          <div className="border-b border-line px-4 py-3">
            <p className="truncate font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          {isAdminRole(user.role) && (
            <div className="border-b border-line py-1">
              <Link href="/admin" role="menuitem" className={`${item} font-medium text-accent-dark`}>
                <span className={`icon-[lucide--shield-check] ${icon} opacity-100`} aria-hidden="true" />Admin dashboard
              </Link>
              {can(user, "content.edit") && (
                <a href="/studio" target="_blank" role="menuitem" className={item}>
                  <span className={`icon-[lucide--pencil-ruler] ${icon}`} aria-hidden="true" />Edit content in Studio
                  <span className={`icon-[lucide--external-link] ml-auto h-3.5 w-3.5 opacity-50`} aria-hidden="true" />
                </a>
              )}
            </div>
          )}
          <Link href="/account#profile" role="menuitem" className={item}><span className={`icon-[lucide--user-round] ${icon}`} aria-hidden="true" />Profile</Link>
          {user.role === "dealer" && <Link href="/orders" role="menuitem" className={item}><span className={`icon-[lucide--receipt-text] ${icon}`} aria-hidden="true" />Your orders</Link>}
          <div className="border-t border-line">
            <ThemeToggle />
          </div>
          <form action={logout} className="border-t border-line">
            <button role="menuitem" className={`${item} w-full text-left text-muted hover:bg-red-50! hover:text-red-700!`}><span className={`icon-[lucide--log-out] ${icon}`} aria-hidden="true" />Sign out</button>
          </form>
        </div>
      </div>
    </div>
  );
}
