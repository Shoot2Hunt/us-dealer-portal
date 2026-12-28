/** Traffic and sales numbers (src/lib/stats.ts), as the browser gets them. */
export const STATS_RANGES = [7, 30, 90] as const;
export type StatsRange = (typeof STATS_RANGES)[number];
export type StatsDay = { date: string; views: number; visitors: number; orders: number; revenue: number };
export type Stats = {
  days: StatsRange;
  totals: { views: number; visitors: number; signedInUsers: number; orders: number; revenue: number; accessRequests: number };
  previous: { views: number; visitors: number; orders: number; revenue: number };
  daily: StatsDay[];
  topPages: { path: string; views: number }[];
  referrers: { host: string; views: number }[];
  devices: { device: string; views: number }[];
  countries: { country: string; views: number }[];
  audience: { dealers: number; admins: number; anonymous: number };
};

/** "▲ 12%" against the period before. Null when there's nothing to compare. */
export function change(now: number, before: number): { text: string; up: boolean | null } | null {
  if (!before) return now ? { text: "New", up: true } : null;
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? { text: "No change", up: null } : { text: `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct).toLocaleString("en-US")}%`, up: pct > 0 };
}

/** Round axis steps from 0 to just past `max`: 0, 50, 100, 150. */
export function axisTicks(max: number): number[] {
  const rough = Math.max(1, max) / 4;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].find((m) => m * unit >= rough)! * unit);
  return Array.from({ length: Math.ceil(Math.max(1, max) / step) + 1 }, (_, i) => i * step);
}
