import { requireCapability } from "@/lib/auth/session";
import { broadcastCounts } from "@/lib/broadcast";
import { BroadcastForm } from "./broadcast-form";

export default async function EmailDealersPage() {
  await requireCapability("dealers.email");
  const counts = await broadcastCounts();
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Email dealers</h1>
        <p className="text-sm text-muted">
          Send an announcement, maintenance notice, promotion or policy update. Who gets it follows each dealer&apos;s choices under Your account →
          Notifications: promotions only go to dealers who opted in, and policy updates go to every active dealer.
        </p>
      </div>
      <BroadcastForm counts={counts} />
    </div>
  );
}
