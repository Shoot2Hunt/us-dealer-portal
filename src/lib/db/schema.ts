import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  index,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["dealer", "brand_admin", "admin", "super_admin"]);
export const userStatusEnum = pgEnum("user_status", ["active", "suspended"]);
export const requestStatusEnum = pgEnum("request_status", ["pending", "approved", "denied"]);
export const orderStatusEnum = pgEnum("order_status", [
  "pending_approval", // just placed: cards authorized (not charged), Woo orders are Dealer Orders until staff approve
  "processing", // fully paid, sent to the brands
  "awaiting_payment", // check or eCheck not yet cleared; Woo orders still Dealer Orders
  "payment_problem", // eCheck returned, etc.
  "failed",
  "cancelled",
]);
export const paymentMethodEnum = pgEnum("payment_method", [
  "card",
  "ach",
  "check",
  "terms", // invoiced: the dealer pays later from the Billing page
]);
export const paymentStatusEnum = pgEnum("payment_status", [
  "authorized", // card, not yet captured
  "captured", // card, done
  "pending_settlement", // eCheck submitted, waiting to settle
  "settled", // eCheck settled
  "awaiting_check",
  "received", // check received
  "declined",
  "voided",
  "returned", // eCheck returned
  "invoiced", // terms: owed, not yet paid
  "superseded", // a check or invoice amount that was paid another way (Billing page)
  "adjustment", // an admin changed what's owed: positive amounts lower the balance, negative ones raise it
]);

export type Address = {
  firstName: string;
  lastName: string;
  company?: string;
  address1: string;
  address2?: string;
  city: string;
  state: string;
  postcode: string;
  phone?: string;
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  company: text("company"),
  phone: text("phone"),
  passwordHash: text("password_hash"),
  role: roleEnum("role").notNull().default("dealer"),
  /** For brand admins: the brand they manage. */
  brandSlug: text("brand_slug"),
  status: userStatusEnum("status").notNull().default("active"),
  fflNumber: text("ffl_number"),
  fflExpires: date("ffl_expires"),
  sotVerified: boolean("sot_verified").notNull().default(false),
  sotExpires: date("sot_expires"),
  /** Null means the dealer can see and order from every brand. */
  allowedBrands: text("allowed_brands").array(),
  /**
   * A dealer_tiers id an admin pinned this dealer to (Admin → Dealers). Null = automatic,
   * from paid spend. If the tier is later deleted, the dealer goes back to automatic.
   */
  tierOverride: text("tier_override"),
  shippingAddress: jsonb("shipping_address").$type<Address>(),
  setupTokenHash: text("setup_token_hash"),
  setupTokenExpires: timestamp("setup_token_expires", { withTimezone: true }),
  /** Account → Profile → Change email: the new address, waiting for its owner to click the link we sent it. */
  pendingEmail: text("pending_email"),
  pendingEmailTokenHash: text("pending_email_token_hash"),
  pendingEmailExpires: timestamp("pending_email_expires", { withTimezone: true }),
  /** Last "forgot password" email, to stop repeated requests from flooding the inbox. */
  passwordResetRequestedAt: timestamp("password_reset_requested_at", { withTimezone: true }),
  /** Bumped to sign the user out everywhere (password change, "sign out other devices"). */
  sessionVersion: integer("session_version").notNull().default(0),
  /** Email preferences (Account → Notifications). Security and payment emails always go out. */
  notifyOrders: boolean("notify_orders").notNull().default(true),
  notifyProducts: boolean("notify_products").notNull().default(true),
  /** "Your order shipped" emails, sent when a brand marks its part Completed in WooCommerce. */
  notifyShipping: boolean("notify_shipping").notNull().default(true),
  /** Portal announcements: new features, tips and maintenance notices (Admin → Email dealers). */
  notifyAnnouncements: boolean("notify_announcements").notNull().default(true),
  /** Marketing (newsletters, offers, sales): opt-in, so off for new accounts. */
  notifyPromotions: boolean("notify_promotions").notNull().default(false),
  /** Account → Login & security → Login alerts: email on a sign-in from a new device or network. */
  alertNewSignIn: boolean("alert_new_sign_in").notNull().default(true),
  /** Login alerts: email when the account is locked after too many failed sign-ins. */
  alertLockout: boolean("alert_lockout").notNull().default(true),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  // --- Two-step verification (authenticator app, TOTP). Secrets are encrypted (src/lib/auth/totp.ts). ---
  /** Set on accounts created since 2FA onboarding: they must set up 2FA (at /setup-2fa) before using the portal. */
  twoFactorRequired: boolean("two_factor_required").notNull().default(false),
  totpSecret: text("totp_secret"),
  /** Secret shown during setup, until the user confirms it with a code. */
  totpPendingSecret: text("totp_pending_secret"),
  totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
  /** Last accepted 30-second step, so a code can't be used twice. */
  totpLastStep: integer("totp_last_step"),
  totpFailedAttempts: integer("totp_failed_attempts").notNull().default(0),
  totpLockedUntil: timestamp("totp_locked_until", { withTimezone: true }),
  /** SHA-256 hashes of unused one-time recovery codes. */
  recoveryCodeHashes: text("recovery_code_hashes").array(),
  /** How the sign-in code arrives once 2FA is on: "app" (authenticator, the default) or "email". */
  twoFactorMethod: text("two_factor_method").$type<"app" | "email">(),
  /** Emailed 6-digit code (src/lib/auth/email-code.ts): keyed hash, expiry, and when it was sent. Cleared once used. */
  emailCodeHash: text("email_code_hash"),
  emailCodeExpires: timestamp("email_code_expires", { withTimezone: true }),
  emailCodeSentAt: timestamp("email_code_sent_at", { withTimezone: true }),
  approvedBy: uuid("approved_by"),
  // --- Billing details (Billing page). ---
  /** Billing name and address; null = same as the shipping address. */
  billingAddress: jsonb("billing_address").$type<Address>(),
  /** Where receipts and invoice emails also go (accounts payable). Null = the login email only. */
  billingEmail: text("billing_email"),
  /** Pre-selected at checkout and on the Billing page. */
  preferredPaymentMethod: paymentMethodEnum("preferred_payment_method"),
  /*
   * Saved-card / Authorize.net columns that already exist in the database but were added
   * outside this codebase. Declared here so `db:push` keeps them (it drops anything the
   * schema doesn't list). Nothing in this app reads or writes them yet.
   */
  authnetCustomerProfileId: text("authnet_customer_profile_id"),
  cardAddAttempts: integer("card_add_attempts").notNull().default(0),
  cardAddWindowStart: timestamp("card_add_window_start", { withTimezone: true }),
  /** Net terms: days to pay an invoiced order (e.g. 30). Null = not approved for terms. */
  paymentTermsDays: integer("payment_terms_days"),
  /** Most the dealer may owe on terms at once. Null = no limit. */
  creditLimit: numeric("credit_limit", { precision: 12, scale: 2 }),
  // --- Payment agreements from signup (src/lib/payment-terms.ts). ---
  /** "card" or "ach": the method the dealer chose to keep on file for auto-debit. */
  autoDebitMethod: text("auto_debit_method"),
  /** When the dealer agreed to be auto-debited on each shipment's ship date (while not on net terms). */
  autoDebitAgreedAt: timestamp("auto_debit_agreed_at", { withTimezone: true }),
  /** When the dealer asked for Net 30. Approved by setting paymentTermsDays (Admin → Dealers). */
  net30RequestedAt: timestamp("net30_requested_at", { withTimezone: true }),
  /**
   * The Net 30 agreement: the full name typed to sign it, the signer's title, which version
   * was signed and when (at signup, or at checkout for a dealer given terms without signing).
   */
  net30SignedName: text("net30_signed_name"),
  net30SignerTitle: text("net30_signer_title"),
  net30AgreementVersion: text("net30_agreement_version"),
  net30SignedAt: timestamp("net30_signed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const accessRequests = pgTable("access_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  company: text("company").notNull(),
  phone: text("phone"),
  brandSlug: text("brand_slug").notNull(),
  fflNumber: text("ffl_number").notNull(),
  fflExpires: date("ffl_expires"),
  /** True when the dealer gave any SOT details (number, expiry or a copy). */
  hasSot: boolean("has_sot").notNull().default(false),
  sotNumber: text("sot_number"),
  sotExpires: date("sot_expires"),
  message: text("message"),
  /** "card" or "ach", kept on file for auto-debit (src/lib/payment-terms.ts). */
  autoDebitMethod: text("auto_debit_method"),
  /** When they agreed to auto-debit on each shipment's ship date. */
  autoDebitAgreedAt: timestamp("auto_debit_agreed_at", { withTimezone: true }),
  /** Asked for Net 30, signing the agreement with this name, title (and version) when the request was sent. */
  net30Requested: boolean("net30_requested").notNull().default(false),
  net30SignedName: text("net30_signed_name"),
  net30SignerTitle: text("net30_signer_title"),
  net30AgreementVersion: text("net30_agreement_version"),
  status: requestStatusEnum("status").notNull().default("pending"),
  handledBy: uuid("handled_by"),
  handledAt: timestamp("handled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const licenseDocKindEnum = pgEnum("license_doc_kind", ["ffl", "sot"]);

/**
 * FFL / SOT copies uploaded with an access request. Linked to the dealer's user
 * once the request is approved. Only admins and that dealer may view them
 * (enforced in /api/license-documents/[id]).
 */
export const licenseDocuments = pgTable("license_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  accessRequestId: uuid("access_request_id"),
  userId: uuid("user_id"),
  kind: licenseDocKindEnum("kind").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  /** File bytes, base64-encoded. Never select this in list queries. */
  data: text("data").notNull(),
  /**
   * For copies uploaded before an access request exists: SHA-256 of the uploading browser's
   * private cookie, so only that browser can attach the file to its request.
   */
  uploadTokenHash: text("upload_token_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailStatusEnum = pgEnum("email_status", [
  "sent", // accepted by the email provider
  "failed", // gave up after retries; shown on /admin/emails
  "logged", // no provider configured (development); printed to the console only
]);

/** On emails that answer a contact message: which one, what was written, and by whom. */
export type LoggedReply = { messageId: string; text: string; by: string };

/** Every email the portal tries to send, so failures are visible and can be retried. */
export const emailLog = pgTable("email_log", {
  id: serial("id").primaryKey(),
  /** What kind of email this is, e.g. "access_request.admin" or "password.reset". */
  kind: text("kind").notNull(),
  to: text("to").array().notNull(),
  subject: text("subject").notNull(),
  status: emailStatusEnum("status").notNull(),
  attempts: integer("attempts").notNull().default(0),
  providerId: text("provider_id"),
  error: text("error"),
  /**
   * Stored so a failed email can be re-sent as-is. Null for emails that contain
   * a password link: those are re-sent by issuing a fresh link instead.
   */
  body: jsonb("body").$type<{ text: string; html?: string; replyTo?: string; replyToName?: string; fromName?: string; reply?: LoggedReply }>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const inventory = pgTable(
  "inventory",
  {
    id: serial("id").primaryKey(),
    store: text("store").notNull(),
    productId: integer("product_id").notNull(),
    /** 0 for simple products. */
    variationId: integer("variation_id").notNull().default(0),
    parentName: text("parent_name"),
    name: text("name").notNull(),
    sku: text("sku"),
    categories: text("categories").array().notNull().default([]),
    manageStock: boolean("manage_stock").notNull().default(false),
    stockQuantity: integer("stock_quantity"),
    stockStatus: text("stock_status").notNull().default("instock"),
    retailPrice: numeric("retail_price", { precision: 12, scale: 2 }),
    imageUrl: text("image_url"),
    permalink: text("permalink"),
    /** Product detail page. Raw HTML from WooCommerce; sanitized when rendered. */
    description: text("description"),
    shortDescription: text("short_description"),
    /** Every product image, main image first. */
    images: text("images").array().notNull().default([]),
    /** This variation's options, e.g. [{ name: "Caliber", option: "9mm" }]. Empty for simple products. */
    attributes: jsonb("attributes").$type<ProductAttribute[]>().notNull().default([]),
    /** Visible, non-variation product attributes shown as specifications. */
    specs: jsonb("specs").$type<ProductSpec[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * When a sync first imported this row. Null for rows already here when product picking
     * started (Admin → Products), so only later arrivals count as "New". Never updated.
     */
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [uniqueIndex("inventory_store_product_variation").on(t.store, t.productId, t.variationId)],
);

export const syncState = pgTable("sync_state", {
  store: text("store").primaryKey(),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastWebhookAt: timestamp("last_webhook_at", { withTimezone: true }),
  lastError: text("last_error"),
});

/** Links a portal dealer to their customer record in each WooCommerce store. */
export const storeCustomers = pgTable(
  "store_customers",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    store: text("store").notNull(),
    wooCustomerId: integer("woo_customer_id").notNull(),
  },
  (t) => [uniqueIndex("store_customers_user_store").on(t.userId, t.store)],
);

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: serial("number").notNull(),
  userId: uuid("user_id").notNull(),
  status: orderStatusEnum("status").notNull(),
  /** What was charged: line totals minus discountTotal. */
  total: numeric("total", { precision: 12, scale: 2 }).notNull(),
  /** Discount code used (upper-case), if any. Counted for the code's usage limits. */
  discountCode: text("discount_code"),
  discountTotal: numeric("discount_total", { precision: 12, scale: 2 }).notNull().default("0"),
  /**
   * The dealer ticked "Allow multiple shipments" at checkout: items may ship as they're ready,
   * each shipment debited on its own. False = ship in full once everything is ready.
   */
  allowMultipleShipments: boolean("allow_multiple_shipments").notNull().default(false),
  shippingAddress: jsonb("shipping_address").$type<Address>().notNull(),
  poNumber: text("po_number"),
  notes: text("notes"),
  /** When an unpaid balance (check or terms) is due. Null = due on receipt. */
  dueDate: date("due_date"),
  /**
   * Shipped on terms and not yet paid in full. These orders are "processing" (released to
   * the brands) but still owe money, so they don't count toward volume tiers.
   */
  invoiceOpen: boolean("invoice_open").notNull().default(false),
  /** When staff approved the order (Admin → Order approvals), and who. Null until then. */
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedBy: text("approved_by"),
  // --- Auto-debit of net-terms invoices (src/lib/auto-debit.ts) ---
  /** An admin turned auto-debit off for this order (Admin → Orders → the order). */
  autoDebitPaused: boolean("auto_debit_paused").notNull().default(false),
  /** Failed auto-debit tries since the amount or due date last changed. Stops at AUTO_DEBIT_MAX_ATTEMPTS. */
  autoDebitAttempts: integer("auto_debit_attempts").notNull().default(0),
  autoDebitLastAttemptAt: timestamp("auto_debit_last_attempt_at", { withTimezone: true }),
  /** Why the last try failed, shown to admins. Null after a success. */
  autoDebitError: text("auto_debit_error"),
  /**
   * The dealer archived it (Account → My orders): out of their Current and All lists, kept under
   * Archived orders. Only tidies the dealer's view; staff and Billing see it as usual.
   */
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A dealer's saved cards and bank accounts. Each brand has its own Authorize.net account, so one
 * card is saved once per account: one row per account, sharing a groupId. A dealer can have
 * several; the default one is used for auto-debit. The details live at Authorize.net (Customer
 * Information Manager); the portal keeps only the profile ids and what to show ("Visa ending 1111").
 */
export const savedPaymentMethods = pgTable(
  "saved_payment_methods",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    /** Store key of the brand's Authorize.net account (src/lib/authnet.ts). */
    merchant: text("merchant").notNull(),
    method: paymentMethodEnum("method").notNull(),
    customerProfileId: text("customer_profile_id").notNull(),
    paymentProfileId: text("payment_profile_id").notNull(),
    /** e.g. "Visa ending 1111" or "Checking ending 6789". */
    label: text("label").notNull(),
    last4: text("last4"),
    /** Card expiry as "MM/YY", typed by the dealer (Authorize.net masks it). */
    expires: text("expires"),
    /** The rows of one saved card or bank account (one per brand account). Null: saved before there could be several. */
    groupId: text("group_id"),
    /** Used for auto-debit and picked first at checkout. Set on every row of the group. */
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("saved_payment_methods_user").on(t.userId), uniqueIndex("saved_payment_methods_group_merchant").on(t.groupId, t.merchant)],
);

export const orderLines = pgTable("order_lines", {
  id: serial("id").primaryKey(),
  orderId: uuid("order_id").notNull(),
  store: text("store").notNull(),
  productId: integer("product_id").notNull(),
  variationId: integer("variation_id").notNull().default(0),
  sku: text("sku"),
  name: text("name").notNull(),
  quantity: integer("quantity").notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 2 }).notNull(),
  /** This line's share of the order's discount code, in dollars. */
  discount: numeric("discount", { precision: 12, scale: 2 }).notNull().default("0"),
});

/** One WooCommerce order per brand per portal order. */
export const storeOrders = pgTable("store_orders", {
  id: serial("id").primaryKey(),
  orderId: uuid("order_id").notNull(),
  store: text("store").notNull(),
  subtotal: numeric("subtotal", { precision: 12, scale: 2 }).notNull(),
  wooOrderId: integer("woo_order_id"),
  wooStatus: text("woo_status"),
  tracking: text("tracking"),
  error: text("error"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  orderId: uuid("order_id").notNull(),
  method: paymentMethodEnum("method").notNull(),
  /** What this pays toward the order (goods). Any card fee is in `fee`, charged on top. */
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  /** Card processing fee charged on top of `amount` (Studio → Payment settings). */
  fee: numeric("fee", { precision: 12, scale: 2 }).notNull().default("0"),
  /** The brand this pays (each brand is paid separately). Null on payments made before that. */
  store: text("store"),
  /**
   * The Authorize.net account the transaction went through: a store key (that brand's own
   * account, src/lib/authnet.ts), or null for the old shared account.
   */
  merchant: text("merchant"),
  status: paymentStatusEnum("status").notNull(),
  transId: text("trans_id"),
  last4: text("last4"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type InventoryRow = typeof inventory.$inferSelect;
export type ProductAttribute = { name: string; option: string };
export type ProductSpec = { name: string; value: string };
export type EmailLogRow = typeof emailLog.$inferSelect;
export type LicenseDocKind =(typeof licenseDocKindEnum.enumValues)[number];
export type Order = typeof orders.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type SavedPaymentMethod = typeof savedPaymentMethods.$inferSelect;

/**
 * One row per page view, recorded by /api/track. No cookies: `visitor` is a salted hash of
 * IP + browser that changes every day, so a person can't be followed across days.
 */
export const pageViews = pgTable(
  "page_views",
  {
    id: serial("id").primaryKey(),
    path: text("path").notNull(),
    /** Host of an outside site that sent the visitor, e.g. "google.com". */
    referrerHost: text("referrer_host"),
    visitor: text("visitor").notNull(),
    userId: uuid("user_id"),
    role: text("role"),
    /** Two-letter country code from the hosting provider, when available. */
    country: text("country"),
    device: text("device").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("page_views_created_at").on(t.createdAt)],
);

/** Failed sign-ins per email address, for the lockout set in Sanity → Security. */
export const loginThrottle = pgTable("login_throttle", {
  /** Lower-cased email. Tracked whether or not an account exists, so lockouts reveal nothing. */
  key: text("key").primaryKey(),
  failures: integer("failures").notNull().default(0),
  firstFailureAt: timestamp("first_failure_at", { withTimezone: true }).notNull().defaultNow(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
});

/**
 * Who did what in the admin area, and when (non-repudiation). Append-only: the app never
 * updates or deletes rows here.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    actorId: uuid("actor_id").notNull(),
    actorEmail: text("actor_email").notNull(),
    action: text("action").notNull(),
    /** What it was done to, e.g. "user:<id>", "order:<id>", "payment:<id>". */
    target: text("target"),
    details: jsonb("details").$type<Record<string, unknown>>(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_created_at").on(t.createdAt)],
);

/**
 * Unexpected server errors, for Admin → Settings → Error log. Written by reportError
 * (src/lib/errors.ts) and by onRequestError (src/instrumentation.ts) for uncaught ones.
 * Pruned after 90 days by /api/cron/logs.
 */
export const errorLog = pgTable(
  "error_log",
  {
    id: serial("id").primaryKey(),
    /** The reference code shown to the user ("7KQ2-M9XD"), or Next's digest for uncaught errors. */
    ref: text("ref"),
    /** Where it happened, e.g. "checkout" or "render /inventory". */
    scope: text("scope").notNull(),
    message: text("message").notNull(),
    stack: text("stack"),
    details: jsonb("details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("error_log_created_at").on(t.createdAt)],
);

/**
 * Sign-in activity, for Admin → Settings → Access log: successful and failed sign-ins,
 * lockouts and sign-outs. Pruned after 180 days by /api/cron/logs.
 */
export const accessLog = pgTable(
  "access_log",
  {
    id: serial("id").primaryKey(),
    /** "sign_in", "sign_in_failed", "locked_out", "two_factor_failed" or "sign_out". */
    event: text("event").notNull(),
    userId: uuid("user_id"),
    /** As typed, lower-cased. Kept for failures where no account matched. */
    email: text("email"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    /** Two-letter country code from the hosting provider, when available. */
    country: text("country"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("access_log_created_at").on(t.createdAt), index("access_log_user").on(t.userId, t.createdAt)],
);

/**
 * "Notify me" on an out-of-stock item. Keyed by store/product/variation (not the inventory
 * row id) so it survives the item being removed and re-added by a sync. `notifiedAt` is set
 * when the back-in-stock email goes out; the alert is then done.
 */
export const stockAlerts = pgTable(
  "stock_alerts",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    store: text("store").notNull(),
    productId: integer("product_id").notNull(),
    /** 0 for simple products. */
    variationId: integer("variation_id").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("stock_alerts_user_item").on(t.userId, t.store, t.productId, t.variationId),
    index("stock_alerts_item").on(t.store, t.productId),
  ],
);

/** Lists a dealer makes for saved items (Account → Wishlists), e.g. "Spring restock". */
export const savedLists = pgTable(
  "saved_lists",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("saved_lists_user").on(t.userId)],
);

/**
 * Products a dealer saved (the heart on the inventory and product pages), listed under Account →
 * Saved items. Keyed by store/product/variation like stock alerts, so a save survives a sync.
 * An item can be in several lists.
 */
export const savedItems = pgTable(
  "saved_items",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    /** A savedLists id, or 0 for the default list ("My wishlist"). */
    listId: integer("list_id").notNull().default(0),
    store: text("store").notNull(),
    productId: integer("product_id").notNull(),
    /** 0 for simple products. */
    variationId: integer("variation_id").notNull().default(0),
    /** The dealer's own note on this item ("Add a note"). */
    note: text("note"),
    /** The dealer's price when it was saved, for "Price dropped 5% (was $X when added)". */
    savedPrice: numeric("saved_price", { precision: 12, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("saved_items_user_list_item").on(t.userId, t.listId, t.store, t.productId, t.variationId)],
);

/**
 * Which WooCommerce products dealers see (Admin → Products). Sync imports every product, but
 * the portal only shows a product once staff tick it. One row per product (all its
 * variations go together), kept apart from `inventory` so a decision survives the sync
 * removing and re-adding the product. No row = new, not decided yet.
 */
export const productListings = pgTable(
  "product_listings",
  {
    store: text("store").notNull(),
    productId: integer("product_id").notNull(),
    /** true = dealers see it; false = staff chose to keep it off the portal. */
    listed: boolean("listed").notNull(),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("product_listings_store_product").on(t.store, t.productId)],
);

// ---------------------------------------------------------------- Admin-edited data
// Edited in Studio through /api/admin/data (src/lib/admin-data). Kept here, not in Sanity,
// because Sanity's free plan only has public datasets: anything stored there can be read by
// anyone who knows the project ID. Ids are text: rows copied from Sanity keep their Sanity id.

const editedTimestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/** Payment, security and site settings: one JSON object per key. */
export const portalSettings = pgTable("portal_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Messages from the contact form (Studio → Inbox). */
export const contactMessages = pgTable(
  "contact_messages",
  {
    id: text("id").primaryKey(),
    /** What staff call it: #1001 and up. An existing database gets it from scripts/number-messages.ts. */
    number: integer("number").notNull().generatedByDefaultAsIdentity({ startWith: 1001 }),
    status: text("status").notNull().default("new"),
    internalNotes: text("internal_notes"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    company: text("company"),
    phone: text("phone"),
    topic: text("topic"),
    message: text("message").notNull(),
    isDealer: boolean("is_dealer").notNull().default(false),
    page: text("page"),
    /** Hashed IP for rate limiting only. Never shown. */
    ipHash: text("ip_hash"),
    ...editedTimestamps,
  },
  (t) => [index("contact_messages_submitted_at").on(t.submittedAt), index("contact_messages_ip_hash").on(t.ipHash, t.submittedAt)],
);

/** Emails people sent back after a reply from Admin → Messages (src/lib/contact-inbox.ts). */
export const contactReplies = pgTable(
  "contact_replies",
  {
    id: serial("id").primaryKey(),
    /** The contact message this belongs to. No foreign key: that message may be in the trash, and be restored. */
    messageId: text("message_id").notNull(),
    fromEmail: text("from_email").notNull(),
    subject: text("subject").notNull(),
    text: text("text").notNull(),
    /** File names only: the files themselves aren't kept. */
    attachments: text("attachments").array().notNull().default([]),
    /** An out-of-office or other automatic answer. */
    auto: boolean("auto").notNull().default(false),
    /** Identifies the email, so one that's delivered twice is saved once. */
    emailKey: text("email_key").notNull().unique(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("contact_replies_message_id").on(t.messageId)],
);

/** Private codes dealers type at checkout. `code` is stored upper-case. */
export const discountCodes = pgTable(
  "discount_codes",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    active: boolean("active").notNull().default(true),
    description: text("description"),
    type: text("type").notNull().default("percent"),
    value: numeric("value", { precision: 12, scale: 2, mode: "number" }).notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    minSubtotal: numeric("min_subtotal", { precision: 12, scale: 2, mode: "number" }),
    maxUses: integer("max_uses"),
    maxUsesPerDealer: integer("max_uses_per_dealer"),
    brands: text("brands").array().notNull().default([]),
    categories: text("categories").array().notNull().default([]),
    skus: text("skus").array().notNull().default([]),
    ...editedTimestamps,
  },
  (t) => [uniqueIndex("discount_codes_code").on(t.code)],
);

/** Promotions shown to dealers, optionally with an automatic % off. */
export const promotions = pgTable("promotions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  active: boolean("active").notNull().default(true),
  summary: text("summary"),
  /** Banner image, uploaded to Sanity's asset CDN (shown to dealers anyway). */
  imageUrl: text("image_url"),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  percentOff: numeric("percent_off", { precision: 5, scale: 2, mode: "number" }),
  brands: text("brands").array().notNull().default([]),
  categories: text("categories").array().notNull().default([]),
  skus: text("skus").array().notNull().default([]),
  sortOrder: integer("sort_order").notNull().default(0),
  ...editedTimestamps,
});

/**
 * Dealer volume tiers (Admin → Dealer tiers, src/lib/tiers.ts). A dealer is in the highest
 * tier whose minSpend their paid spend in the last 12 months reaches. Ordered by minSpend;
 * the lowest starts at $0. While the table is empty, the defaults in src/lib/tiers.ts apply.
 */
export const dealerTiers = pgTable("dealer_tiers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  minSpend: numeric("min_spend", { precision: 12, scale: 2, mode: "number" }).notNull(),
  percentOff: numeric("percent_off", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
  ...editedTimestamps,
});

/** Dealer-only settings for one WooCommerce product (dealer price, hidden, featured…). */
export const productSettings = pgTable(
  "product_settings",
  {
    id: text("id").primaryKey(),
    store: text("store").notNull(),
    /** WooCommerce product + variation (0 = simple product). Preferred match; SKU is a fallback. */
    productId: integer("product_id"),
    variationId: integer("variation_id").notNull().default(0),
    sku: text("sku"),
    label: text("label"),
    hidden: boolean("hidden").notNull().default(false),
    dealerPrice: numeric("dealer_price", { precision: 12, scale: 2, mode: "number" }),
    saleStarts: timestamp("sale_starts", { withTimezone: true }),
    saleEnds: timestamp("sale_ends", { withTimezone: true }),
    minQuantity: integer("min_quantity"),
    featured: boolean("featured").notNull().default(false),
    dealerNote: text("dealer_note"),
    ...editedTimestamps,
  },
  (t) => [uniqueIndex("product_settings_product").on(t.store, t.productId, t.variationId)],
);

export type ShippingRestriction = { categorySlug?: string; states?: string[]; message?: string };

/** Per-brand dealer rules. The brand's name, logo and colors stay in Sanity (public). */
export const brandRules = pgTable("brand_rules", {
  id: text("id").primaryKey(), // the store key, e.g. "silencerco"
  notificationEmails: text("notification_emails").array().notNull().default([]),
  dealerDiscountPercent: numeric("dealer_discount_percent", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
  sotRequiredCategories: text("sot_required_categories").array().notNull().default([]),
  shippingRestrictions: jsonb("shipping_restrictions").$type<ShippingRestriction[]>().notNull().default([]),
  ...editedTimestamps,
});


/**
 * Studio → Trash. Whatever an admin deletes in Studio lands here first and can be restored
 * until `expiresAt` (30 days, src/lib/trash.ts), then it's removed for good.
 *   source "data":   a row of an admin-data table (src/lib/admin-data); `kind` is its collection
 *                    key and `data` the whole row, dates as ISO strings.
 *   source "sanity": a Sanity document; `kind` is its type and `data` is
 *                    { published, draft }. Studio puts these back itself, with the admin's own
 *                    Sanity login (the portal doesn't write to Sanity).
 */
export const trashItems = pgTable(
  "trash_items",
  {
    id: text("id").primaryKey(),
    source: text("source").$type<"data" | "sanity">().notNull(),
    kind: text("kind").notNull(),
    /** The deleted record's or document's own id. */
    itemId: text("item_id").notNull(),
    title: text("title").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    deletedById: uuid("deleted_by_id"),
    deletedByEmail: text("deleted_by_email"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("trash_items_expires_at").on(t.expiresAt), index("trash_items_deleted_at").on(t.deletedAt)],
);
