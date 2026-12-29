/**
 * The admin-edited data that lives in Postgres instead of Sanity (Sanity's free plan only has
 * public datasets). One definition per collection drives both sides:
 *  - the server checks and cleans every save with `cleanValues` (src/lib/admin-data/server.ts)
 *  - Studio draws the form from the same fields (src/sanity/data)
 *
 * Plain data and pure functions with no server imports, so it is safe in Studio.
 * Field names match the Drizzle column names in src/lib/db/schema.ts.
 */
import { BRAND_OPTIONS, BRANDS, MULTI_BRAND } from "../brands";
import { CONTACT_TOPICS } from "../contact";
import { CONTENT_COLLECTIONS, type CleanField } from "./content-defs";
import { ADMIN_ROLES, ROLE_INFO, type Capability } from "../auth/roles";

export type Values = Record<string, unknown>;
export type Option = { title: string; value: string | number };

type Base = {
  name: string;
  title: string;
  description?: string;
  required?: boolean;
  /** Shown but never changed by a save (e.g. what a dealer typed into the contact form). */
  readOnly?: boolean;
  /** Hidden in the form (its value is still kept), e.g. options that only apply to one kind. */
  hidden?: (v: Values) => boolean;
  /** Sits beside the next half-width field. */
  half?: boolean;
};

export type Field = Base &
  (
    | { type: "string"; max?: number; min?: number; pattern?: RegExp; patternMessage?: string; upper?: boolean; lower?: boolean; placeholder?: string; email?: boolean; /** "href": the link picker, kept as an address. */ ui?: "color" | "href" }
    | { type: "text"; rows?: number; max?: number; code?: boolean }
    /** A key or password: saved on the server, never sent back to the browser (see maskSecrets). */
    | { type: "secret"; pattern?: RegExp; patternMessage?: string }
    | { type: "number"; min?: number; max?: number; integer?: boolean; positive?: boolean; default?: number; ui?: "dealerPrice" }
    | { type: "boolean"; default?: boolean }
    | { type: "datetime" }
    /** A calendar day, saved as "YYYY-MM-DD" (e.g. a licence expiry). */
    | { type: "date" }
    | { type: "select"; options: Option[]; default?: string | number; radio?: boolean; ui?: "themes" }
    | { type: "multi"; options: Option[]; default?: string[] }
    | { type: "tags"; lower?: boolean; email?: boolean }
    | { type: "image" }
    /** `rowType`: what Sanity calls one row, for content kept there. */
    | { type: "rows"; fields: Field[]; itemTitle: (row: Values) => string; max?: number; rowType?: string }
    /** Has its own editor in the portal admin (menus, page text) and its own check. */
    | { type: "custom"; ui: "link" | "menu" | "sections" | "body"; empty?: unknown; clean: (raw: unknown, cleanField: CleanField) => [unknown, string?] }
    /** No value of its own: the product finder for product settings. */
    | { type: "productPicker" }
  );

export type Section = { title?: string; description?: string; fields: Field[] };
export type RowView = { title: string; subtitle?: string; muted?: boolean; badges?: { text: string; tone: "positive" | "caution" | "critical" | "primary" | "default" }[] };
/** A change bulk actions apply to every selected record: these values, over what each already has. */
export type BulkAction = { id: string; title: string; values: Values };
/** A button on a saved record that does something other than save (e.g. send an email). */
export type RecordAction = { id: string; title: string; description?: string };

export type CollectionDef = {
  key: string;
  title: string;
  /** "Discount code", for "New discount code" and messages. */
  singular: string;
  /** "list": many rows. "singleton": one settings object. "keyed": one row per fixed id (brands). */
  kind: "list" | "singleton" | "keyed";
  description?: string;
  /** Where it's kept: Postgres unless it says Sanity (public content, see content-defs.ts). */
  store?: "sanity";
  /** Can be saved as a draft before dealers see it (Sanity only). */
  drafts?: boolean;
  /** Who may read and save it (src/lib/auth/roles.ts). Default: content.edit. */
  capability?: Capability;
  sections: Section[];
  canCreate?: boolean;
  canDuplicate?: boolean;
  canDelete?: boolean;
  /** Changes that can be made to many records at once from the list (Studio bulk actions). */
  bulk?: BulkAction[];
  /** For "keyed": the rows that exist (others can't be created). */
  fixedIds?: { id: string; title: string }[];
  /** Cross-field checks: field name → message. */
  validate?: (v: Values) => Record<string, string>;
  /** How a row looks in the Studio list. */
  row?: (v: Values) => RowView;
  /** Fields searched by the list's search box. */
  search?: string[];
  /** Filters the list pane can be opened with (e.g. the inbox by status). */
  filters?: Record<string, (v: Values) => boolean>;
  /** Buttons shown on a saved record, run on the server (src/lib/admin-data/server.ts runRecordAction). */
  actions?: RecordAction[];
  /** The line under "Saved" / "Created" in Studio. Default: dealers see it on their next page load. */
  savedNote?: string;
};

// ---------------------------------------------------------------- Shared field sets

const US_STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY"
  .split(" ")
  .map((s) => ({ title: s, value: s }));

const scopeSection = (what: string): Section => ({
  title: "What it applies to",
  description: `Limit the ${what} to these brands, categories or SKUs. Leave all three empty to cover everything.`,
  fields: [
    { name: "brands", title: "Brands", type: "multi", options: BRAND_OPTIONS },
    { name: "categories", title: "Category slugs", description: "WooCommerce category slugs, e.g. suppressors or ammo-9mm.", type: "tags", lower: true },
    { name: "skus", title: "SKUs", type: "tags" },
  ],
});

const datesSection = (title: string): Section => ({
  title,
  fields: [
    { name: "startsAt", title: "Starts", description: "Leave blank to start right away.", type: "datetime", half: true },
    { name: "endsAt", title: "Ends", description: "Leave blank to run until you turn it off.", type: "datetime", half: true },
  ],
});

const endsAfterStarts = (start: string, end: string) => (v: Values) => {
  const s = v[start], e = v[end];
  return typeof s === "string" && typeof e === "string" && Date.parse(e) <= Date.parse(s) ? { [end]: "Must be after the start" } : {};
};

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Turn on / turn off, for lists with an `active` switch. */
const ON_OFF: BulkAction[] = [
  { id: "on", title: "Turn on", values: { active: true } },
  { id: "off", title: "Turn off", values: { active: false } },
];
const brandName = (key: unknown) => BRANDS.find((b) => b.key === key)?.name ?? String(key ?? "");
const day = (iso: unknown) => (typeof iso === "string" ? new Date(iso).toLocaleDateString() : null);

// ---------------------------------------------------------------- Collections

export const discountCodes: CollectionDef = {
  key: "discountCodes",
  title: "Discount codes",
  singular: "Discount code",
  kind: "list",
  description: "Private: codes are never shown anywhere in the portal. They only work for dealers you give them to.",
  canCreate: true,
  canDuplicate: true,
  canDelete: true,
  bulk: ON_OFF,
  sections: [
    {
      fields: [
        { name: "code", title: "Code", description: "What dealers type at checkout. Letters, numbers and dashes; not case-sensitive.", type: "string", required: true, min: 3, max: 30, pattern: /^[A-Za-z0-9-]+$/, patternMessage: "Letters, numbers and dashes only", upper: true },
        { name: "active", title: "Turned on", type: "boolean", default: true },
        { name: "type", title: "Discount type", type: "select", radio: true, required: true, default: "percent", options: [{ title: "% off", value: "percent" }, { title: "$ off the order", value: "amount" }] },
        { name: "value", title: "Amount", description: "Percent (1–90) or dollars, depending on the type above.", type: "number", required: true, positive: true },
      ],
    },
    datesSection("When it works"),
    {
      title: "Limits",
      fields: [
        { name: "minSubtotal", title: "Minimum order ($)", description: "Minimum cart total.", type: "number", min: 0 },
        { name: "maxUses", title: "Total uses allowed", description: "Blank = unlimited.", type: "number", integer: true, min: 1, half: true },
        { name: "maxUsesPerDealer", title: "Uses per dealer", description: "Blank = unlimited.", type: "number", integer: true, min: 1, half: true },
      ],
    },
    scopeSection("code"),
  ],
  validate: (v) => ({
    ...endsAfterStarts("startsAt", "endsAt")(v),
    ...(v.type === "percent" && typeof v.value === "number" && v.value > 90 ? { value: "At most 90%" } : {}),
  }),
  row: (v) => ({
    title: `${v.active === false ? "(off) " : ""}${String(v.code ?? "")}`,
    subtitle: typeof v.value === "number" ? (v.type === "amount" ? `${usd(v.value)} off` : `${v.value}% off`) : undefined,
    muted: v.active === false,
  }),
  search: ["code"],
};

export const promotions: CollectionDef = {
  key: "promotions",
  title: "Promotions",
  singular: "Promotion",
  kind: "list",
  canCreate: true,
  canDuplicate: true,
  canDelete: true,
  bulk: ON_OFF,
  sections: [
    {
      fields: [
        { name: "title", title: "Title", type: "string", required: true, max: 80 },
        { name: "active", title: "Turned on", type: "boolean", default: true },
        { name: "summary", title: "Short description", type: "text", rows: 3, max: 400 },
        { name: "imageUrl", title: "Banner image", type: "image" },
      ],
    },
    datesSection("When it runs"),
    {
      title: "Automatic sale",
      fields: [
        {
          name: "percentOff",
          title: "Take this % off automatically",
          description: "Optional. Applied to the dealer price of everything this promotion covers while it runs, and shown as a sale. Leave blank for a showcase-only promotion.",
          type: "number",
          min: 1,
          max: 90,
        },
      ],
    },
    scopeSection("promotion"),
    { fields: [{ name: "sortOrder", title: "Sort order", description: "Lower numbers show first.", type: "number", integer: true, default: 0 }] },
  ],
  validate: endsAfterStarts("startsAt", "endsAt"),
  row: (v) => ({
    title: `${v.active === false ? "(off) " : ""}${String(v.title ?? "Untitled")}`,
    subtitle: [typeof v.percentOff === "number" ? `${v.percentOff}% off` : "Showcase", day(v.endsAt) ? `ends ${day(v.endsAt)}` : null].filter(Boolean).join(" · "),
    muted: v.active === false,
  }),
  search: ["title", "summary"],
};

export const productSettings: CollectionDef = {
  key: "productSettings",
  title: "Product settings",
  singular: "Product setting",
  kind: "list",
  description: "Dealer-only settings for one WooCommerce product. Open products from Catalog → Products to link them automatically.",
  canCreate: true,
  canDelete: true,
  bulk: [
    { id: "hide", title: "Hide from dealers", values: { hidden: true } },
    { id: "show", title: "Show to dealers", values: { hidden: false } },
    { id: "feature", title: "Feature", values: { featured: true } },
    { id: "unfeature", title: "Stop featuring", values: { featured: false } },
  ],
  sections: [
    {
      fields: [
        { name: "product", title: "Product", type: "productPicker" },
        // Which product these settings belong to: filled in by the product finder.
        { name: "store", title: "Brand", type: "select", options: BRAND_OPTIONS, required: true, hidden: () => true },
        { name: "productId", title: "WooCommerce product ID", type: "number", integer: true, min: 1, hidden: () => true },
        { name: "variationId", title: "WooCommerce variation ID", type: "number", integer: true, min: 0, default: 0, hidden: () => true },
        { name: "sku", title: "SKU", type: "string", max: 100, hidden: () => true },
        { name: "label", title: "Label", type: "string", max: 200, hidden: () => true },
        { name: "hidden", title: "Hide from dealers", type: "boolean", default: false },
        {
          name: "dealerPrice",
          title: "Dealer price ($)",
          description: "Replaces the regular dealer price. Lower than regular = shown to dealers as a sale, with the old price crossed out.",
          type: "number",
          min: 0,
          ui: "dealerPrice",
        },
        { name: "saleStarts", title: "Price starts", description: "Optional. Leave both dates blank for a permanent price.", type: "datetime", half: true },
        { name: "saleEnds", title: "Price ends", description: "Optional. After this, dealers pay the regular price again.", type: "datetime", half: true },
        { name: "minQuantity", title: "Minimum order quantity", type: "number", integer: true, min: 1 },
        { name: "featured", title: "Featured", type: "boolean", default: false },
        { name: "dealerNote", title: "Note shown to dealers", type: "string", max: 300 },
      ],
    },
  ],
  validate: (v) => ({
    ...endsAfterStarts("saleStarts", "saleEnds")(v),
    ...(!v.store || (typeof v.productId !== "number" && !v.sku) ? { product: "Pick the product these settings are for" } : {}),
  }),
  row: (v) => ({
    title: `${String(v.label || v.sku || (v.productId ? `Product #${v.productId}` : "Product"))}${v.hidden ? " (hidden)" : ""}`,
    subtitle: [brandName(v.store), v.sku, typeof v.dealerPrice === "number" ? usd(v.dealerPrice) : null, day(v.saleEnds) ? `until ${day(v.saleEnds)}` : null]
      .filter(Boolean)
      .join(" · "),
    muted: v.hidden === true,
  }),
  search: ["label", "sku"],
};

export const brandRules: CollectionDef = {
  key: "brandRules",
  title: "Brand rules",
  singular: "Brand rules",
  kind: "keyed",
  description: "Private dealer rules for each brand. The brand's name, logo and colors are under Catalog → Brands.",
  fixedIds: BRANDS.map((b) => ({ id: b.key, title: b.name })),
  sections: [
    {
      fields: [
        { name: "dealerDiscountPercent", title: "Default dealer discount (%) off retail", description: "Used when a product has no dealer price of its own.", type: "number", min: 0, max: 100, default: 0 },
        { name: "sotRequiredCategories", title: "WooCommerce category slugs that need a verified SOT", description: "For example: suppressors. Dealers without a current SOT can't order these.", type: "tags", lower: true },
        {
          name: "shippingRestrictions",
          title: "Shipping restrictions",
          type: "rows",
          itemTitle: (r) => `${String(r.categorySlug || "All products")} → ${((r.states as string[] | undefined) ?? []).join(", ") || "no states"}`,
          fields: [
            { name: "categorySlug", title: "Category slug (blank = every product)", type: "string", max: 100, lower: true },
            { name: "states", title: "Can't ship to", type: "multi", options: US_STATES },
            { name: "message", title: "Message shown to the dealer", type: "string", max: 200 },
          ],
        },
      ],
    },
  ],
  row: (v) => ({
    title: brandName(v.id),
    subtitle: [`${Number(v.dealerDiscountPercent ?? 0)}% dealer discount`, ((v.shippingRestrictions as unknown[]) ?? []).length ? "shipping rules" : null].filter(Boolean).join(" · "),
  }),
};

export const CONTACT_STATUSES: Option[] = [
  { title: "New", value: "new" },
  { title: "In progress", value: "in_progress" },
  { title: "Resolved", value: "resolved" },
];

export const contactMessages: CollectionDef = {
  key: "contactMessages",
  title: "Messages",
  singular: "Message",
  kind: "list",
  canDelete: true,
  // One per status: "Mark as resolved" and so on.
  bulk: CONTACT_STATUSES.map((s) => ({ id: `status-${s.value}`, title: `Mark as ${s.title.toLowerCase()}`, values: { status: s.value } })),
  sections: [
    {
      fields: [
        { name: "status", title: "Status", type: "select", radio: true, options: CONTACT_STATUSES, default: "new", required: true },
        { name: "internalNotes", title: "Notes", type: "text", rows: 3, max: 5000 },
      ],
    },
    {
      title: "Message",
      fields: [
        { name: "submittedAt", title: "Received", type: "datetime", readOnly: true },
        { name: "name", title: "Name", type: "string", readOnly: true },
        { name: "email", title: "Email", type: "string", readOnly: true },
        { name: "company", title: "Company", type: "string", readOnly: true },
        { name: "phone", title: "Phone", type: "string", readOnly: true },
        { name: "topic", title: "Topic", type: "select", options: [...CONTACT_TOPICS], readOnly: true },
        { name: "message", title: "Message", type: "text", rows: 8, readOnly: true },
        { name: "isDealer", title: "Sent by a signed-in dealer", type: "boolean", readOnly: true },
        { name: "page", title: "Sent from", type: "string", readOnly: true },
      ],
    },
  ],
  row: (v) => ({
    title: `${v.status === "new" ? "● " : ""}${String(v.name ?? v.email ?? "Unknown")}`,
    subtitle: [CONTACT_TOPICS.find((t) => t.value === v.topic)?.title, typeof v.submittedAt === "string" ? new Date(v.submittedAt).toLocaleString() : null].filter(Boolean).join(" · "),
  }),
  search: ["number", "name", "email", "company", "message"],
  filters: {
    new: (v) => (v.status ?? "new") === "new",
    in_progress: (v) => v.status === "in_progress",
    resolved: (v) => v.status === "resolved",
  },
};

// ---------------------------------------------------------------- Users (the portal's users table)

/*
 * Dealer and admin accounts. Saved through src/lib/admin-data/users.ts, not the generic table
 * code: only these fields are read or written (never passwords or 2FA secrets), emails must be
 * unique, and a new account can be emailed its set-password link.
 */

const WELCOME_ACTION: RecordAction = {
  id: "welcome",
  title: "Send welcome email",
  description: "Emails them a welcome with a fresh link to set their password. Any earlier link stops working.",
};

const STATUS_OPTIONS: Option[] = [
  { title: "Active", value: "active" },
  { title: "Suspended (can't sign in)", value: "suspended" },
];
const isSaved = (v: Values) => typeof v.id === "string";

const accountFields = (signsIn: string): Field[] => [
  { name: "name", title: "Name", type: "string", required: true, min: 2, max: 100 },
  {
    name: "email",
    title: "Email",
    description: `${signsIn} with this. To change it later, use Change email in Admin → Dealers (it tells both addresses).`,
    type: "string",
    required: true,
    lower: true,
    email: true,
    max: 200,
  },
];

const inviteSection: Section = {
  title: "Welcome email",
  fields: [
    {
      name: "sendInvite",
      title: "Send a welcome email",
      description: "With a link to set their password. Turn off to add the account quietly: you can send it later with the Send welcome email button.",
      type: "boolean",
      default: true,
      hidden: isSaved,
    },
  ],
};

export const dealers: CollectionDef = {
  key: "dealers",
  title: "Dealers",
  singular: "Dealer",
  kind: "list",
  capability: "dealers.edit",
  description: "Dealer accounts. Added here they're approved straight away. Delete or reset 2FA from Admin → Dealers.",
  canCreate: true,
  actions: [WELCOME_ACTION],
  savedNote: "Changes apply on their next page load.",
  sections: [
    {
      fields: [
        ...accountFields("The dealer signs in"),
        { name: "company", title: "Company", type: "string", max: 200 },
        { name: "phone", title: "Phone", type: "string", max: 40 },
        { name: "status", title: "Status", type: "select", radio: true, options: STATUS_OPTIONS, default: "active", required: true },
      ],
    },
    {
      title: "Licences",
      fields: [
        { name: "fflNumber", title: "FFL number", type: "string", max: 40 },
        { name: "fflExpires", title: "FFL expires", type: "date", half: true },
        { name: "sotExpires", title: "SOT expires", type: "date", half: true },
        { name: "sotVerified", title: "SOT verified", description: "Needed to order SOT-only products (Brand rules).", type: "boolean", default: false },
      ],
    },
    {
      title: "Ordering",
      fields: [
        { name: "allowedBrands", title: "Brands they can order", description: "None ticked = every brand.", type: "multi", options: BRAND_OPTIONS, hidden: () => !MULTI_BRAND },
        { name: "paymentTermsDays", title: "Net terms (days)", description: "Lets them choose invoicing at checkout. Blank = no terms.", type: "number", integer: true, min: 1, max: 180, half: true },
        { name: "creditLimit", title: "Credit limit ($)", description: "Most they can owe on invoices at once. Blank = no limit.", type: "number", min: 0, max: 999_999_999, half: true },
      ],
    },
    inviteSection,
  ],
  row: (v) => ({
    title: `${String(v.company || v.name || v.email || "Dealer")}${v.status === "suspended" ? " (suspended)" : ""}`,
    subtitle: [v.company ? v.name : null, v.email, v.pending ? "pending approval" : null].filter(Boolean).join(" · "),
    muted: v.status === "suspended",
  }),
  search: ["company", "name", "email", "fflNumber"],
};

export const admins: CollectionDef = {
  key: "admins",
  title: "Admins",
  singular: "Admin",
  kind: "list",
  capability: "admins.manage",
  description: "Portal staff. Remove an admin or reset their 2FA from Admin → Dealers → Admins.",
  canCreate: true,
  actions: [WELCOME_ACTION],
  savedNote: "A new role or a suspension signs them out so it takes effect now.",
  sections: [
    {
      fields: [
        ...accountFields("They sign in"),
        {
          name: "role",
          title: "Role",
          type: "select",
          radio: true,
          required: true,
          default: "admin",
          options: ADMIN_ROLES.map((r) => ({ title: `${ROLE_INFO[r].label}: ${ROLE_INFO[r].description}`, value: r })),
        },
        { name: "brandSlug", title: "Brand they manage", type: "select", options: BRAND_OPTIONS, default: BRANDS[0].key, hidden: (v) => v.role !== "brand_admin" || !MULTI_BRAND },
        { name: "status", title: "Status", type: "select", radio: true, options: STATUS_OPTIONS, default: "active", required: true },
      ],
    },
    inviteSection,
  ],
  row: (v) => ({
    title: `${String(v.name || v.email || "Admin")}${v.status === "suspended" ? " (suspended)" : ""}`,
    subtitle: [ROLE_INFO[v.role as keyof typeof ROLE_INFO]?.label, v.email].filter(Boolean).join(" · "),
    muted: v.status === "suspended",
  }),
  search: ["name", "email"],
};

// ---------------------------------------------------------------- Settings (one object each)

export const paymentSettings: CollectionDef = {
  key: "paymentSettings",
  title: "Payment settings",
  singular: "Payment settings",
  kind: "singleton",
  capability: "settings.manage",
  sections: [
    {
      fields: [
        { name: "enableCard", title: "Accept credit cards", description: "Only for brands with their own Authorize.net account set up (Settings → Payment accounts). Other brands take checks and invoicing.", type: "boolean", default: true },
        {
          name: "cardFeePercent",
          title: "Card fee %",
          description:
            "Added on top of card payments and shown to the dealer before they pay, e.g. 2. Leave at 0 for no fee. Check the limits with your merchant provider first: card networks cap surcharges (Visa at 3%), don't allow them on debit or prepaid cards, need about 30 days' notice, and some states restrict them.",
          type: "number",
          min: 0,
          max: 10,
          default: 2,
        },
        { name: "enableAch", title: "Accept ACH (eCheck)", description: "Turn on once eCheck.Net is approved on each brand's Authorize.net account (Settings → Payment accounts shows which are).", type: "boolean", default: false },
        { name: "enableCheck", title: "Accept mailed checks", type: "boolean", default: true },
        { name: "allowSplit", title: "Let dealers pay each brand differently", description: "Each brand in an order is paid separately. On: e.g. card for one brand, check for another. Off: one method for the whole order.", type: "boolean", default: true },
        { name: "enableTerms", title: "Allow invoicing (net terms)", description: "Only dealers given payment terms under Users → Dealers see the Net terms option (e.g. \"Net 30\") at checkout.", type: "boolean", default: true },
        {
          name: "autoDebitEnabled",
          title: "Auto-debit net-terms invoices",
          description:
            "Charge each unpaid net-terms invoice to the card or bank account the dealer saved on their Billing page. Runs every morning. Set or skip it per order on the admin order page.",
          type: "boolean",
          default: false,
        },
        {
          name: "autoDebitDaysAfterDue",
          title: "Days after the due date to auto-debit",
          description: "2 matches the Net 30 agreement (debited 32 days after the invoice starts). 0 = on the due date.",
          type: "number",
          integer: true,
          min: 0,
          max: 30,
          default: 2,
        },
        { name: "checkDueDays", title: "Days to pay a check order", description: "When a check order counts as past due on the dealer's Billing page.", type: "number", integer: true, min: 0, max: 120, default: 14 },
        { name: "checkPayableTo", title: "Make checks payable to", type: "string", max: 200 },
        { name: "checkMailingAddress", title: "Mail checks to", type: "text", rows: 4, max: 1000 },
        { name: "checkoutNote", title: "Note shown at checkout", type: "text", rows: 3, max: 2000 },
      ],
    },
  ],
};

export const RECAPTCHA_FORMS: Option[] = [
  { title: "Sign in", value: "login" },
  { title: "Request access", value: "requestAccess" },
  { title: "Forgot password", value: "forgotPassword" },
  { title: "Contact", value: "contact" },
];
const recaptchaOff = (v: Values) => v.recaptchaEnabled !== true;

export const securitySettings: CollectionDef = {
  key: "securitySettings",
  title: "Security",
  singular: "Security settings",
  kind: "singleton",
  capability: "settings.manage",
  description: "Limits are enforced in the portal too, so values outside the allowed range are clamped.",
  sections: [
    {
      title: "Two-step verification",
      fields: [
        { name: "requireTwoFactorAdmins", title: "Require for admins", description: "Admins without it are sent to set it up before they can use the admin area.", type: "boolean", default: false },
        { name: "requireTwoFactorDealers", title: "Require for dealers", type: "boolean", default: false },
      ],
    },
    {
      title: "Sign-in",
      fields: [
        { name: "sessionDays", title: "Stay signed in for (days)", description: "1–30. Applies to new sign-ins.", type: "number", integer: true, min: 1, max: 30, default: 7, required: true },
        { name: "maxLoginAttempts", title: "Wrong passwords before lockout", description: "3–10, per email address.", type: "number", integer: true, min: 3, max: 10, default: 5, required: true },
        { name: "lockoutMinutes", title: "Lockout length (minutes)", description: "5–1440.", type: "number", integer: true, min: 5, max: 1440, default: 15, required: true },
      ],
    },
    {
      title: "Passwords",
      fields: [
        { name: "passwordMinLength", title: "Minimum password length", description: "10–64.", type: "number", integer: true, min: 10, max: 64, default: 10, required: true },
        { name: "blockCommonPasswords", title: "Block common passwords", type: "boolean", default: true },
      ],
    },
    {
      title: "Bot protection (Google reCAPTCHA v3)",
      description:
        "Invisible spam and bot check on the public forms. Get both keys at google.com/recaptcha/admin (choose reCAPTCHA v3 and add your domain), paste them below, then turn it on.",
      fields: [
        { name: "recaptchaEnabled", title: "Turn on reCAPTCHA", description: "Stays off until both keys below are saved, so a missing key never locks people out.", type: "boolean", default: false },
        { name: "recaptchaSiteKey", title: "Site key", description: "The public key from Google (starts with 6L…).", type: "string", pattern: /^[\w-]{20,60}$/, patternMessage: "Paste the site key exactly as Google shows it" },
        {
          name: "recaptchaSecretKey",
          title: "Secret key",
          description: "The private key from Google (also starts with 6L…). Kept on the server and never shown again after saving. The RECAPTCHA_SECRET_KEY environment variable, if set, is used instead.",
          type: "secret",
          pattern: /^[\w-]{20,60}$/,
          patternMessage: "Paste the secret key exactly as Google shows it",
        },
        {
          name: "recaptchaMinScore",
          title: "Strictness",
          description: "Google scores each visitor from 0.0 (bot) to 1.0 (person). Lower scores than this are blocked. 0.5 is Google's suggestion; raise it if spam gets through, lower it if real dealers are blocked.",
          type: "select",
          radio: true,
          default: 0.5,
          options: [
            { title: "0.3 · relaxed", value: 0.3 },
            { title: "0.5 · recommended", value: 0.5 },
            { title: "0.7 · strict", value: 0.7 },
            { title: "0.9 · very strict", value: 0.9 },
          ],
          hidden: recaptchaOff,
        },
        { name: "recaptchaForms", title: "Protect these forms", type: "multi", options: RECAPTCHA_FORMS, default: RECAPTCHA_FORMS.map((f) => String(f.value)), hidden: recaptchaOff },
      ],
    },
  ],
};

export const pluginSettings: CollectionDef = {
  key: "pluginSettings",
  title: "Site settings",
  singular: "Site settings",
  description: "Analytics, the cookie banner and maintenance mode.",
  kind: "singleton",
  capability: "settings.manage",
  sections: [
    {
      title: "Analytics & tracking",
      description: "Third-party tracking. Portal visit statistics are recorded separately and need no setup.",
      fields: [
        { name: "analyticsEnabled", title: "Turned on", type: "boolean", default: false },
        { name: "ga4Id", title: "Google Analytics 4 measurement ID", description: "Looks like G-ABC123XYZ.", type: "string", upper: true, pattern: /^G-[A-Z0-9]{4,15}$/, patternMessage: "Should look like G-ABC123XYZ", hidden: (v) => v.analyticsEnabled !== true },
        { name: "gtmId", title: "Google Tag Manager container ID", description: "Looks like GTM-ABC1234.", type: "string", upper: true, pattern: /^GTM-[A-Z0-9]{4,12}$/, patternMessage: "Should look like GTM-ABC1234", hidden: (v) => v.analyticsEnabled !== true },
        { name: "metaPixelId", title: "Meta (Facebook) Pixel ID", description: "Numbers only.", type: "string", pattern: /^\d{8,20}$/, patternMessage: "Numbers only", hidden: (v) => v.analyticsEnabled !== true },
      ],
    },
    {
      title: "Cookie consent banner",
      description: "When on, analytics & tracking only load after the visitor accepts.",
      fields: [
        { name: "cookieConsentEnabled", title: "Turned on", type: "boolean", default: false },
        { name: "cookieMessage", title: "Message", type: "text", rows: 2, max: 500, hidden: (v) => v.cookieConsentEnabled !== true },
        { name: "cookieAcceptLabel", title: "Accept button", type: "string", max: 30, hidden: (v) => v.cookieConsentEnabled !== true, half: true },
        { name: "cookieDeclineLabel", title: "Decline button", type: "string", max: 30, hidden: (v) => v.cookieConsentEnabled !== true, half: true },
        { name: "cookieShowPrivacyLink", title: "Link to the Privacy Policy", type: "boolean", default: true, hidden: (v) => v.cookieConsentEnabled !== true },
      ],
    },
    {
      title: "Maintenance mode",
      description: "Dealers see this message instead of the portal. Admins can still sign in and use everything.",
      fields: [
        { name: "maintenanceEnabled", title: "Turned on", type: "boolean", default: false },
        { name: "maintenanceTitle", title: "Title", type: "string", max: 100, hidden: (v) => v.maintenanceEnabled !== true },
        { name: "maintenanceMessage", title: "Message", type: "text", rows: 3, max: 1000, hidden: (v) => v.maintenanceEnabled !== true },
        { name: "maintenanceUntil", title: "Expected back (optional)", type: "datetime", hidden: (v) => v.maintenanceEnabled !== true },
      ],
    },
  ],
};

export const COLLECTIONS = {
  discountCodes,
  promotions,
  productSettings,
  brandRules,
  contactMessages,
  dealers,
  admins,
  paymentSettings,
  securitySettings,
  pluginSettings,
  ...CONTENT_COLLECTIONS,
} satisfies Record<string, CollectionDef>;
export type CollectionKey = keyof typeof COLLECTIONS;

export const getCollection = (key: string): CollectionDef | null => (Object.hasOwn(COLLECTIONS, key) ? COLLECTIONS[key as CollectionKey] : null);

// ---------------------------------------------------------------- Values

/** Every field with a value, sections flattened. */
export const valueFields = (def: CollectionDef): Field[] => def.sections.flatMap((s) => s.fields).filter((f) => f.type !== "productPicker");

function fieldDefault(f: Field): unknown {
  switch (f.type) {
    case "boolean":
      return f.default ?? false;
    case "number":
      return f.default ?? null;
    case "select":
      return f.default ?? null;
    case "multi":
      return f.default ? [...f.default] : [];
    case "tags":
    case "rows":
      return [];
    case "custom":
      return f.empty ?? null;
    default:
      return null;
  }
}

/** A new, empty record: every field at its default. */
export function defaultValues(def: CollectionDef): Values {
  return Object.fromEntries(valueFields(def).map((f) => [f.name, fieldDefault(f)]));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Clean one field's value. Returns [value, error?]. */
function cleanField(f: Field, raw: unknown): [unknown, string?] {
  const blank = raw === undefined || raw === null || raw === "";
  switch (f.type) {
    case "string": {
      if (blank) return [null, f.required ? "Required" : undefined];
      if (typeof raw !== "string") return [null, "Must be text"];
      let s = raw.trim();
      if (f.upper) s = s.toUpperCase();
      if (f.lower) s = s.toLowerCase();
      if (!s) return [null, f.required ? "Required" : undefined];
      if (f.min && s.length < f.min) return [s, `At least ${f.min} characters`];
      if (f.max && s.length > f.max) return [s, `At most ${f.max} characters`];
      if (f.pattern && !f.pattern.test(s)) return [s, f.patternMessage ?? "Not in the right format"];
      if (f.email && !EMAIL.test(s)) return [s, "Not a valid email address"];
      return [s];
    }
    case "secret": {
      if (blank) return [null, f.required ? "Required" : undefined];
      if (typeof raw !== "string") return [null, "Must be text"];
      const s = raw.trim();
      if (!s) return [null, f.required ? "Required" : undefined];
      if (f.pattern && !f.pattern.test(s)) return [null, f.patternMessage ?? "Not in the right format"];
      return [s];
    }
    case "text": {
      if (blank) return [null, f.required ? "Required" : undefined];
      if (typeof raw !== "string") return [null, "Must be text"];
      const s = raw.trim();
      if (!s) return [null, f.required ? "Required" : undefined];
      if (f.max && s.length > f.max) return [s, `Too long (at most ${f.max.toLocaleString()} characters)`];
      return [s];
    }
    case "number": {
      if (blank) return [f.default ?? null, f.required && f.default === undefined ? "Required" : undefined];
      const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
      if (!Number.isFinite(n)) return [null, "Must be a number"];
      if (f.integer && !Number.isInteger(n)) return [n, "Must be a whole number"];
      if (f.positive && n <= 0) return [n, "Must be more than 0"];
      if (f.min !== undefined && n < f.min) return [n, `At least ${f.min}`];
      if (f.max !== undefined && n > f.max) return [n, `At most ${f.max}`];
      return [f.integer ? n : Math.round(n * 100) / 100];
    }
    case "boolean":
      return [raw === undefined || raw === null ? (f.default ?? false) : raw === true];
    case "datetime": {
      if (blank) return [null, f.required ? "Required" : undefined];
      const t = typeof raw === "string" ? Date.parse(raw) : NaN;
      if (Number.isNaN(t)) return [null, "Not a valid date"];
      return [new Date(t).toISOString()];
    }
    case "date": {
      if (blank) return [null, f.required ? "Required" : undefined];
      const s = typeof raw === "string" ? raw.slice(0, 10) : "";
      return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? [s] : [null, "Not a valid date"];
    }
    case "select": {
      if (blank) return [f.default ?? null, f.required && f.default === undefined ? "Required" : undefined];
      const hit = f.options.find((o) => o.value === raw || String(o.value) === String(raw));
      return hit ? [hit.value] : [f.default ?? null, "Pick one of the options"];
    }
    case "multi": {
      if (!Array.isArray(raw)) return [f.default ? [...f.default] : []];
      const allowed = new Set(f.options.map((o) => String(o.value)));
      return [[...new Set(raw.map(String))].filter((x) => allowed.has(x))];
    }
    case "tags": {
      if (!Array.isArray(raw)) return [[]];
      const out = [...new Set(raw.filter((x): x is string => typeof x === "string").map((x) => (f.lower || f.email ? x.trim().toLowerCase() : x.trim())).filter(Boolean))];
      if (out.length > 500) return [out.slice(0, 500), "At most 500 entries"];
      if (out.some((x) => x.length > 200)) return [out, "An entry is too long"];
      const bad = f.email ? out.find((x) => !EMAIL.test(x)) : undefined;
      return bad ? [out, `“${bad}” isn't a valid email address`] : [out];
    }
    case "image": {
      if (blank) return [null];
      return typeof raw === "string" && raw.startsWith("https://cdn.sanity.io/images/") && raw.length < 500 ? [raw] : [null, "Upload the image again"];
    }
    case "rows": {
      if (!Array.isArray(raw)) return [[]];
      const most = f.max ?? 100;
      if (raw.length > most) return [raw, `At most ${most}`];
      let err: string | undefined;
      const rows = raw.map((r, i) => {
        const obj = r && typeof r === "object" ? (r as Values) : {};
        const out: Values = {};
        for (const sub of f.fields) {
          const [v, e] = cleanField(sub, obj[sub.name]);
          out[sub.name] = v;
          if (e && !err) err = `Row ${i + 1}, ${sub.title}: ${e}`;
        }
        return out;
      });
      return [rows, err];
    }
    case "custom": {
      const [v, e] = f.clean(raw, cleanField);
      return [v, e ?? (f.required && (v === null || v === undefined) ? "Required" : undefined)];
    }
    case "productPicker":
      return [undefined];
  }
}

/**
 * What the browser gets in place of a saved secret: whether one is saved, never its value.
 * Sending the marker back unchanged keeps the saved secret; a new string replaces it; null removes it.
 */
export type SecretMarker = { secretSaved: boolean };
export const isSecretMarker = (v: unknown): v is SecretMarker => !!v && typeof v === "object" && "secretSaved" in v;

/** Replace every secret field's value with its marker, for anything sent to the browser. */
export function maskSecrets(def: CollectionDef, values: Values): Values {
  const out = { ...values };
  for (const f of valueFields(def)) if (f.type === "secret") out[f.name] = { secretSaved: typeof values[f.name] === "string" && values[f.name] !== "" } satisfies SecretMarker;
  return out;
}

/**
 * Check and clean a record. Read-only fields keep their `existing` value. Returns the cleaned
 * values and any errors by field (cross-field checks from `def.validate` included).
 */
export function cleanValues(def: CollectionDef, input: Values, existing?: Values | null): { values: Values; errors: Record<string, string> } {
  const values: Values = {};
  const errors: Record<string, string> = {};
  const merged = { ...defaultValues(def), ...(existing ?? {}), ...input };
  for (const f of valueFields(def)) {
    if (f.readOnly) {
      values[f.name] = existing ? existing[f.name] ?? null : fieldDefault(f);
      continue;
    }
    // A secret the form didn't touch comes back as the "saved" marker (or not at all): keep it.
    if (f.type === "secret" && (input[f.name] === undefined || isSecretMarker(input[f.name]))) {
      values[f.name] = existing?.[f.name] ?? null;
      continue;
    }
    const [v, e] = cleanField(f, merged[f.name]);
    if (!e) values[f.name] = v;
    // A hidden field can't be fixed in the form: an invalid value there is dropped, not an error.
    else if (f.hidden?.(merged)) values[f.name] = fieldDefault(f);
    else {
      values[f.name] = v;
      errors[f.name] = e;
    }
  }
  Object.assign(errors, def.validate?.(values) ?? {});
  return { values, errors };
}
