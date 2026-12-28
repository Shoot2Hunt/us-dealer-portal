import { requireCapability } from "@/lib/auth/session";
import { getStats, statsRange } from "@/lib/stats";
import { AnalyticsView } from "./analytics-view";

export const metadata = { title: "Analytics · Admin" };

export default async function AnalyticsPage({ searchParams }: PageProps<"/admin/analytics">) {
  const [admin, sp] = await Promise.all([requireCapability("orders.view"), searchParams]);
  return <AnalyticsView stats={await getStats(admin, statsRange(sp.days))} />;
}
