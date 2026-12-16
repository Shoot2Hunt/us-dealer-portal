/**
 * The admin-edited data that lives in Postgres instead of Sanity (Sanity's free plan only has
 * public datasets). One definition per collection drives both sides:
 *  - the server checks and cleans every save with `cleanValues` (src/lib/admin-data/server.ts)
 *  - Studio draws the form from the same fields (src/sanity/data)
 *
 * Plain data and pure functions with no server imports, so it is safe in Studio.
 * Field names match the Drizzle column names in src/lib/db/schema.ts.
 */
import { BRAND_OPTIONS, BRANDS } from "../brands";
import { CONTACT_TOPICS } from "../contact";
import { NAV_ICONS } from "../nav-icons";
import type { Capability } from "../auth/roles";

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
    | { type: "string"; max?: number; min?: number; pattern?: RegExp; patternMessage?: string; upper?: boolean; lower?: boolean; placeholder?: string; email?: boolean }
    | { type: "text"; rows?: number; max?: number; code?: boolean }
    | { type: "number"; min?: number; max?: number; integer?: boolean; positive?: boolean; default?: number; ui?: "dealerPrice" }
    | { type: "boolean"; default?: boolean }
    | { type: "datetime" }
    | { type: "select"; options: Option[]; default?: string | number; radio?: boolean }
    | { type: "multi"; options: Option[]; default?: string[] }
    | { type: "tags"; lower?: boolean; email?: boolean }
    | { type: "image" }
    /** Program code with an "Upload a file" button that reads the file into the box. */
    | { type: "code"; max: number; rows?: number; accept?: string }
    | { type: "rows"; fields: Field[]; itemTitle: (row: Values) => string }
    /** No value of its own: the product finder for product settings. */
    | { type: "productPicker" }
  );

export type Section = { title?: string; description?: string; fields: Field[] };
export type RowView = { title: string; subtitle?: string; muted?: boolean; badges?: { text: string; tone: "positive" | "caution" | "critical" | "primary" | "default" }[] };

export type CollectionDef = {
  key: string;
  title: string;
  /** "Discount code", for "New discount code" and messages. */
  singular: string;
  /** "list": many rows. "singleton": one settings object. "keyed": one row per fixed id (brands). */
  kind: "list" | "singleton" | "keyed";
  description?: string;
  /** Who may read and save it (src/lib/auth/roles.ts). Default: content.edit. */
  capability?: Capability;
  sections: Section[];
  canCreate?: boolean;
  canDuplicate?: boolean;
  canDelete?: boolean;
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
  sections: [
    {
      fields: [
        { name: "code", title: "Code", description: "What dealers type at checkout. Letters, numbers and dashes; not case-sensitive.", type: "string", required: true, min: 3, max: 30, pattern: /^[A-Za-z0-9-]+$/, patternMessage: "Letters, numbers and dashes only", upper: true },
        { name: "active", title: "Turned on", type: "boolean", default: true },
        { name: "description", title: "Shown to the dealer when applied", type: "string", max: 120 },
        { name: "type", title: "Discount type", type: "select", radio: true, required: true, default: "percent", options: [{ title: "% off", value: "percent" }, { title: "$ off the order", value: "amount" }] },
        { name: "value", title: "Amount", description: "Percent (1–90) or dollars, depending on the type above.", type: "number", required: true, positive: true },
      ],
    },
    datesSection("When it works"),
    {
      title: "Limits",
      fields: [
        { name: "minSubtotal", title: "Minimum order ($)", description: "Of the items the code applies to.", type: "number", min: 0 },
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
  search: ["code", "description"],
};

export const promotions: CollectionDef = {
  key: "promotions",
  title: "Promotions",
  singular: "Promotion",
  kind: "list",
  canCreate: true,
  canDuplicate: true,
  canDelete: true,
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
        { name: "notificationEmails", title: "Emails notified of access requests and orders", type: "tags", email: true },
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
  sections: [
    {
      fields: [
        { name: "status", title: "Status", type: "select", radio: true, options: CONTACT_STATUSES, default: "new", required: true },
        { name: "internalNotes", title: "Internal notes", description: "Only visible here in Studio.", type: "text", rows: 3, max: 5000 },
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
  search: ["name", "email", "company", "message"],
  filters: {
    new: (v) => (v.status ?? "new") === "new",
    in_progress: (v) => v.status === "in_progress",
    resolved: (v) => v.status === "resolved",
  },
};

const isApp = (v: Values) => (v.kind ?? "app") === "app";
/** Uploaded programs are capped so one bad upload can't bloat every page. */
export const MAX_PLUGIN_BYTES = 1_000_000;

export const customPlugins: CollectionDef = {
  key: "customPlugins",
  title: "Custom plugins",
  singular: "Custom plugin",
  kind: "list",
  // Site scripts run inside every signed-in session, super admins included.
  capability: "settings.manage",
  canCreate: true,
  canDuplicate: true,
  canDelete: true,
  sections: [
    {
      title: "Plugin",
      fields: [
        { name: "name", title: "Name", type: "string", required: true, max: 60 },
        { name: "enabled", title: "Turned on", type: "boolean", default: false },
        { name: "description", title: "Notes (for admins)", type: "text", rows: 2, max: 2000 },
        {
          name: "kind",
          title: "Type",
          type: "select",
          radio: true,
          required: true,
          default: "app",
          options: [
            { title: "App: runs in a secure sandbox (recommended)", value: "app" },
            { title: "Site script: runs directly on portal pages with full access", value: "script" },
          ],
        },
        {
          name: "acknowledged",
          title: "I understand this code runs with full access to signed-in dealers' and admins' sessions, and I trust its source",
          description: "Site scripts stay off until this is ticked. Only add code from vendors you trust.",
          type: "boolean",
          default: false,
          hidden: isApp,
        },
        {
          name: "code",
          title: "Code",
          description:
            "Apps: a full HTML document or fragment (it can include its own <script> and <style>). Site scripts: an HTML snippet as given by the vendor (e.g. <script>…</script>). Upload an .html or .js file, or paste the code.",
          type: "code",
          max: MAX_PLUGIN_BYTES,
          rows: 14,
          accept: ".html,.htm,.js,text/html,text/javascript,application/javascript",
        },
      ],
    },
    {
      title: "Where it shows",
      fields: [
        { name: "showAsPage", title: "Give it its own page", description: "At /apps/<slug>, for signed-in users.", type: "boolean", default: true, hidden: (v) => !isApp(v) },
        { name: "slug", title: "Slug", description: "Lower-case letters, numbers and dashes.", type: "string", max: 60, lower: true, pattern: /^[a-z0-9-]+$/, patternMessage: "Lower-case letters, numbers and dashes only", hidden: (v) => !isApp(v) || v.showAsPage === false },
        { name: "menuLabel", title: "Link in the header menu", description: "Leave blank to keep the page out of the menu (link to it yourself).", type: "string", max: 40, hidden: (v) => !isApp(v) || v.showAsPage === false },
        { name: "menuIcon", title: "Menu icon", type: "select", options: NAV_ICONS, hidden: (v) => !isApp(v) || v.showAsPage === false },
        {
          name: "embeds",
          title: "Also show it on",
          type: "multi",
          options: [
            { title: "Top of the Inventory page", value: "inventory" },
            { title: "Product pages (below the details)", value: "product" },
          ],
          hidden: (v) => !isApp(v),
        },
        { name: "audience", title: "Who sees it", type: "select", radio: true, default: "all", options: [{ title: "Dealers and admins", value: "all" }, { title: "Admins only (for testing)", value: "admins" }], hidden: (v) => !isApp(v) },
        { name: "height", title: "Height (pixels)", description: "Starting height. Apps can resize themselves (see the developer notes on the app's page).", type: "number", integer: true, min: 100, max: 4000, default: 600, hidden: (v) => !isApp(v) },
        { name: "shareProfile", title: "Share the viewer's name and company with the app", type: "boolean", default: false, hidden: (v) => !isApp(v) },
        {
          name: "scriptScope",
          title: "Run on",
          type: "select",
          radio: true,
          default: "portal",
          options: [
            { title: "Signed-in portal pages", value: "portal" },
            { title: "Every page, including sign-in and public pages", value: "all" },
          ],
          hidden: isApp,
        },
      ],
    },
  ],
  validate: (v): Record<string, string> => (isApp(v) && v.showAsPage !== false && !v.slug ? { slug: "Needed for the app's page" } : {}),
  row: (v) => ({
    title: `${v.enabled ? "" : "(off) "}${String(v.name ?? "Untitled plugin")}`,
    subtitle: v.kind === "script" ? "Site script" : "Sandboxed app",
    muted: !v.enabled,
  }),
  search: ["name", "description"],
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
        { name: "enableCard", title: "Accept credit cards", description: "Only for brands with their own Authorize.net account set up (Admin → Payments). Other brands take checks and invoicing.", type: "boolean", default: true },
        {
          name: "cardFeePercent",
          title: "Card fee %",
          description:
            "Added on top of card payments and shown to the dealer before they pay, e.g. 3.5. Leave at 0 for no fee. Check the limits with your merchant provider first: card networks cap surcharges (Visa at 3%), don't allow them on debit or prepaid cards, need about 30 days' notice, and some states restrict them.",
          type: "number",
          min: 0,
          max: 10,
          default: 3.5,
        },
        { name: "enableAch", title: "Accept ACH (eCheck)", description: "Turn on once eCheck.Net is approved on each brand's Authorize.net account (Admin → Payments shows which are).", type: "boolean", default: false },
        { name: "enableCheck", title: "Accept mailed checks", type: "boolean", default: true },
        { name: "allowSplit", title: "Let dealers pay each brand differently", description: "Each brand in an order is paid separately. On: e.g. card for one brand, check for another. Off: one method for the whole order.", type: "boolean", default: true },
        { name: "enableTerms", title: "Allow invoicing (net terms)", description: "Only dealers given payment terms in Admin → Dealers see the \"Invoice me\" option. They pay from the Billing page.", type: "boolean", default: true },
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
        "Invisible spam and bot check on the public forms. Get keys at google.com/recaptcha/admin (choose reCAPTCHA v3, add your domain). The site key goes here; the secret key goes in the RECAPTCHA_SECRET_KEY environment variable in Vercel, never here.",
      fields: [
        { name: "recaptchaEnabled", title: "Turn on reCAPTCHA", description: "Stays off until both the site key below and RECAPTCHA_SECRET_KEY are set, so a missing key never locks people out.", type: "boolean", default: false },
        { name: "recaptchaSiteKey", title: "Site key", description: "The public key from Google (starts with 6L…).", type: "string", pattern: /^[\w-]{20,60}$/, patternMessage: "Paste the site key exactly as Google shows it", hidden: recaptchaOff },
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
  title: "Plugins",
  singular: "Plugin settings",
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
  customPlugins,
  paymentSettings,
  securitySettings,
  pluginSettings,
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
    case "code":
      return "";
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
    case "text":
    case "code": {
      if (blank) return [f.type === "code" ? "" : null, f.required ? "Required" : undefined];
      if (typeof raw !== "string") return [null, "Must be text"];
      const s = f.type === "code" ? raw : raw.trim();
      if (!s.trim()) return [f.type === "code" ? "" : null, f.required ? "Required" : undefined];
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
      if (raw.length > 100) return [raw.slice(0, 100), "At most 100 rows"];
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
    case "productPicker":
      return [undefined];
  }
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
