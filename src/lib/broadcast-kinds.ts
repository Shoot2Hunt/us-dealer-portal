/** Plain data, safe for client components. */

/** What a staff email to dealers is about (Admin → Email dealers). It decides who gets it. */
export const BROADCAST_KINDS = {
  announcement: { label: "Announcement", hint: "New features, tips and how-tos", why: "you get portal announcements" },
  maintenance: { label: "Maintenance notice", hint: "Planned downtime or service changes", why: "you get portal announcements" },
  promotion: { label: "Promotion or newsletter", hint: "Offers, seasonal sales and newsletters (opt-in)", why: "you opted in to promotions" },
  policy: { label: "Policy update", hint: "Privacy policy or terms changes: goes to every active account", why: "it affects your account" },
} as const;
export type BroadcastKind = keyof typeof BROADCAST_KINDS;
