import { requireSignedIn } from "@/lib/auth/session";
import { isPendingDealer } from "@/lib/auth/roles";
import { PortalChrome } from "@/components/portal-chrome";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSignedIn();
  return (
    <PortalChrome user={user}>
      {/* New dealers can order before approval (src/lib/dealer-accounts.ts): say what that means. */}
      {isPendingDealer(user) && (
        <p className="mb-4 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          <span className="icon-[lucide--shield-check] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Welcome! We&apos;re verifying your FFL and SOT. You can place orders now: they&apos;re held until we approve your account, cards are only authorized
            (not charged) until then, and nothing ships before approval. We&apos;ll email you when you&apos;re approved.
          </span>
        </p>
      )}
      {children}
    </PortalChrome>
  );
}
