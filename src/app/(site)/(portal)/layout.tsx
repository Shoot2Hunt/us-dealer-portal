import { requireSignedIn } from "@/lib/auth/session";
import { PortalChrome } from "@/components/portal-chrome";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSignedIn();
  return <PortalChrome user={user}>{children}</PortalChrome>;
}
