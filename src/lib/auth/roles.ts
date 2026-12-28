/**
 * Roles and what each may do, like WordPress roles and capabilities. Every permission
 * check in the portal goes through `can()` (or `allBrands()` for brand scoping), so
 * changing what a role may do means editing ROLE_CAPS below and nothing else.
 *
 * Plain data with no server imports: safe for pages, actions, API routes and the proxy.
 */

export const ROLES = ["dealer", "brand_admin", "admin", "super_admin"] as const;
export type Role = (typeof ROLES)[number];

/** Roles that can be given from Admin → Dealers → Admins, most powerful first. */
export const ADMIN_ROLES = ["super_admin", "admin", "brand_admin"] as const satisfies readonly Role[];
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  dealer: { label: "Dealer", description: "Orders from the portal." },
  brand_admin: {
    label: "Brand admin",
    description: "One brand only: handles its access requests, sees its dealers and orders, picks its dealer products, edits content in Studio.",
  },
  admin: {
    label: "Admin",
    description: "All brands: handles access requests, approves new orders, sees dealers, orders and payments, picks dealer products, runs store syncs, edits content in Studio.",
  },
  super_admin: {
    label: "Super admin",
    description: "Everything, including managing admins, dealer licences and terms, refunds, order edits and the email log.",
  },
};

export const CAPABILITIES = {
  "profile.edit": "Edit their own profile, password and 2FA",
  "requests.manage": "Approve or deny access requests",
  "dealers.view": "See dealers and admins",
  "dealers.send_link": "Re-send a dealer's password link",
  "dealers.edit": "Change dealer licences, brands, terms and status",
  "users.reset_2fa": "Reset someone's two-step verification",
  "admins.manage": "Add, change and remove admins",
  "orders.view": "See orders",
  "orders.retry_store": "Retry sending an order to a store",
  "orders.approve": "Approve or reject new orders (charges or voids the dealer's card)",
  "orders.edit": "Edit, bulk-update and cancel/refund orders",
  "payments.view": "See the payments page",
  "payments.record": "Mark checks and invoices paid",
  "stores.sync": "See store sync status and run a full sync",
  "catalog.manage": "Choose which products dealers see",
  "tiers.manage": "Edit dealer volume tiers (spend levels and % off)",
  "dealers.email": "Email dealers announcements, maintenance notices, promotions and policy updates",
  "emails.view": "See and retry the email log",
  "logs.view": "See the error log and access log (sign-ins, with IP addresses)",
  "content.edit": "Edit pages, blog posts, announcements, brands, the look of the portal, promotions, discount codes, product prices, messages and trash",
  "settings.manage": "Edit payment, security and site settings (analytics, cookie banner, maintenance mode, catalog)",
  "cache.purge": "Purge the site cache",
} as const;
export type Capability = keyof typeof CAPABILITIES;

const ADMIN_BASE: Capability[] = [
  "profile.edit",
  "requests.manage",
  "dealers.view",
  "dealers.send_link",
  "orders.view",
  "orders.retry_store",
  "catalog.manage",
  "content.edit",
];

const ROLE_CAPS: Record<Role, ReadonlySet<Capability>> = {
  dealer: new Set(["profile.edit"]),
  brand_admin: new Set(ADMIN_BASE),
  admin: new Set([...ADMIN_BASE, "orders.approve", "payments.view", "stores.sync", "settings.manage", "cache.purge", "tiers.manage", "dealers.email"]),
  super_admin: new Set(Object.keys(CAPABILITIES) as Capability[]),
};

type HasRole = { role: Role | string };

export function can(user: HasRole | null | undefined, cap: Capability): boolean {
  // Own keys only: a role like "constructor" must not reach Object.prototype.
  return !!user && Object.hasOwn(ROLE_CAPS, user.role) && ROLE_CAPS[user.role as Role].has(cap);
}

export function isAdminRole(role: string | null | undefined): role is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(role ?? "");
}

/** Admins who work across every brand. Brand admins only see their own brand. */
export function allBrands(user: HasRole): boolean {
  return user.role === "admin" || user.role === "super_admin";
}

/** May this user act on something belonging to `brandSlug`? */
export function canManageBrand(user: HasRole & { brandSlug: string | null }, brandSlug: string): boolean {
  return isAdminRole(user.role) && (allBrands(user) || user.brandSlug === brandSlug);
}

export const roleLabel = (role: string) => ROLE_INFO[role as Role]?.label ?? role;

/**
 * A dealer who signed up through Request access and isn't approved yet. They can sign in and
 * order; their orders wait in Order approvals, and approving one also approves them. Every
 * approved dealer has an approver on record (`approvedBy`), so a dealer without one is pending.
 */
export function isPendingDealer(user: { role: Role; approvedBy: string | null }): boolean {
  return user.role === "dealer" && !user.approvedBy;
}
