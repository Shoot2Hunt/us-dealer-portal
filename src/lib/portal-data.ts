import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { and, asc, desc, eq } from "drizzle-orm";
import { brandRules, customPlugins, db, discountCodes, portalSettings, productSettings, promotions, type ShippingRestriction } from "@/lib/db";
import { MAX_PLUGIN_BYTES, RECAPTCHA_FORMS } from "@/lib/admin-data/defs";

/**
 * Admin-edited data the portal reads from Postgres (edited in Studio through /api/admin/data).
 * It used to live in Sanity, but Sanity's free plan only has public datasets, so prices,
 * discount codes, brand rules and settings could be read by anyone with the project ID.
 *
 * Reads are cached and tagged PORTAL_DATA_TAG; every save in Studio clears that tag, so a
 * change shows on the next page load. A database error falls back to the safe defaults.
 */
export const PORTAL_DATA_TAG = "portal-data";
/** Fallback refresh, in case a cache clear is ever missed. */
const REVALIDATE = 300;

function cached<T>(name: string, fn: () => Promise<T>, fallback: T): () => Promise<T> {
  const load = unstable_cache(fn, ["portal-data", name], { tags: [PORTAL_DATA_TAG], revalidate: REVALIDATE });
  // React's cache() de-duplicates within one page render.
  return cache(async () => {
    try {
      return await load();
    } catch (err) {
      console.error(`Portal data "${name}" failed to load`, err);
      return fallback;
    }
  });
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : undefined);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

// ---------------------------------------------------------------- Settings

type Raw = Record<string, unknown>;
const settings = cached(
  "settings",
  async () => Object.fromEntries((await db().select().from(portalSettings)).map((r) => [r.key, r.value])) as Record<string, Raw>,
  {} as Record<string, Raw>,
);

export type PaymentSettings = {
  enableCard: boolean;
  /** Card fee added on top of card payments, as a percent (e.g. 3.5). 0 = none. */
  cardFeePercent: number;
  enableAch: boolean;
  enableCheck: boolean;
  allowSplit: boolean;
  maxSplitParts: number;
  /** Dealers with payment terms may choose "Invoice me" at checkout. */
  enableTerms: boolean;
  /** Days after ordering that an unpaid check order becomes past due. */
  checkDueDays: number;
  checkPayableTo?: string;
  checkMailingAddress?: string;
  checkoutNote?: string;
};

export async function getPaymentSettings(): Promise<PaymentSettings> {
  const s = (await settings()).paymentSettings ?? {};
  const bool = (k: string, d: boolean) => (typeof s[k] === "boolean" ? (s[k] as boolean) : d);
  return {
    enableCard: bool("enableCard", true),
    cardFeePercent: Math.min(10, Math.max(0, Number(s.cardFeePercent ?? 3.5) || 0)),
    // Off until eCheck.Net is approved on the brands' Authorize.net accounts.
    enableAch: bool("enableAch", false),
    enableCheck: bool("enableCheck", true),
    allowSplit: bool("allowSplit", true),
    maxSplitParts: 3,
    enableTerms: bool("enableTerms", true),
    checkDueDays: Math.min(120, Math.max(0, Math.round(Number(s.checkDueDays ?? 14)) || 0)),
    checkPayableTo: str(s.checkPayableTo),
    checkMailingAddress: str(s.checkMailingAddress),
    checkoutNote: str(s.checkoutNote),
  };
}

export type SecuritySettings = {
  requireTwoFactorAdmins: boolean;
  requireTwoFactorDealers: boolean;
  sessionDays: number;
  maxLoginAttempts: number;
  lockoutMinutes: number;
  passwordMinLength: number;
  blockCommonPasswords: boolean;
  /** Google reCAPTCHA v3 (Studio → Security → Bot protection). Use src/lib/recaptcha.ts, which also checks the secret key. */
  recaptcha: { enabled: boolean; siteKey?: string; minScore: number; forms: string[] };
};

/**
 * Security policy from Studio. Every number is clamped to a safe range here, so a typo or
 * an unreachable database can only ever fall back to the secure defaults.
 */
export async function getSecuritySettings(): Promise<SecuritySettings> {
  const s = (await settings()).securitySettings ?? {};
  const siteKey = str(s.recaptchaSiteKey);
  return {
    requireTwoFactorAdmins: s.requireTwoFactorAdmins === true,
    requireTwoFactorDealers: s.requireTwoFactorDealers === true,
    sessionDays: clamp(s.sessionDays, 1, 30, 7),
    maxLoginAttempts: clamp(s.maxLoginAttempts, 3, 10, 5),
    lockoutMinutes: clamp(s.lockoutMinutes, 5, 1440, 15),
    passwordMinLength: clamp(s.passwordMinLength, 10, 64, 10),
    blockCommonPasswords: s.blockCommonPasswords !== false,
    recaptcha: {
      enabled: s.recaptchaEnabled === true,
      siteKey: siteKey && /^[\w-]{20,60}$/.test(siteKey) ? siteKey : undefined,
      minScore: typeof s.recaptchaMinScore === "number" ? Math.min(0.9, Math.max(0.1, s.recaptchaMinScore)) : 0.5,
      forms: Array.isArray(s.recaptchaForms) ? s.recaptchaForms.filter((f: unknown): f is string => typeof f === "string") : RECAPTCHA_FORMS.map((f) => String(f.value)),
    },
  };
}

export type PluginSettings = {
  analytics: { enabled: boolean; ga4Id?: string; gtmId?: string; metaPixelId?: string };
  cookieConsent: { enabled: boolean; message: string; acceptLabel: string; declineLabel: string; showPrivacyLink: boolean };
  maintenance: { enabled: boolean; title: string; message: string; until?: string };
};

const ID_PATTERNS = { ga4Id: /^G-[A-Z0-9]{4,15}$/, gtmId: /^GTM-[A-Z0-9]{4,12}$/, metaPixelId: /^\d{8,20}$/ } as const;

export async function getPluginSettings(): Promise<PluginSettings> {
  const p = (await settings()).pluginSettings ?? {};
  // IDs end up inside script URLs, so anything not matching the exact format is dropped.
  const id = (k: keyof typeof ID_PATTERNS) => {
    const v = str(p[k]);
    return v && ID_PATTERNS[k].test(v) ? v : undefined;
  };
  const until = str(p.maintenanceUntil);
  return {
    analytics: { enabled: p.analyticsEnabled === true, ga4Id: id("ga4Id"), gtmId: id("gtmId"), metaPixelId: id("metaPixelId") },
    cookieConsent: {
      enabled: p.cookieConsentEnabled === true,
      message: str(p.cookieMessage) ?? "We use cookies to understand how the portal is used and to improve it.",
      acceptLabel: str(p.cookieAcceptLabel) ?? "Accept",
      declineLabel: str(p.cookieDeclineLabel) ?? "Decline",
      showPrivacyLink: p.cookieShowPrivacyLink !== false,
    },
    maintenance: {
      enabled: p.maintenanceEnabled === true,
      title: str(p.maintenanceTitle) ?? "We'll be right back",
      message: str(p.maintenanceMessage) ?? "The dealer portal is down for scheduled maintenance. Please check back soon.",
      // Only a future time is worth showing ("Expected back …").
      until: until && Date.parse(until) > Date.now() ? until : undefined,
    },
  };
}

// ---------------------------------------------------------------- Brand rules

export type BrandRules = {
  notificationEmails: string[];
  dealerDiscountPercent: number;
  sotRequiredCategories: string[];
  shippingRestrictions: ShippingRestriction[];
};

/** Private dealer rules per brand, keyed by store key. Brands without saved rules get none. */
export const getBrandRules = cached(
  "brand-rules",
  async () =>
    Object.fromEntries(
      (await db().select().from(brandRules)).map((r) => [
        r.id,
        {
          notificationEmails: r.notificationEmails,
          dealerDiscountPercent: Math.min(100, Math.max(0, r.dealerDiscountPercent || 0)),
          sotRequiredCategories: r.sotRequiredCategories,
          shippingRestrictions: Array.isArray(r.shippingRestrictions) ? r.shippingRestrictions : [],
        } satisfies BrandRules,
      ]),
    ) as Record<string, BrandRules>,
  {} as Record<string, BrandRules>,
);

// ---------------------------------------------------------------- Product settings

export type ProductOverride = {
  storeKey: string;
  /** WooCommerce product + variation (0 = simple product). Preferred match; SKU is a fallback. */
  productId?: number;
  variationId?: number;
  sku?: string;
  hidden?: boolean;
  dealerPrice?: number;
  minQuantity?: number;
  featured?: boolean;
  dealerNote?: string;
  /** Optional window for dealerPrice; outside it the normal price applies. */
  saleStarts?: string;
  saleEnds?: string;
};

export const getProductOverrides = cached(
  "product-settings",
  async (): Promise<ProductOverride[]> =>
    (await db().select().from(productSettings)).map((r) => ({
      storeKey: r.store,
      productId: r.productId ?? undefined,
      variationId: r.variationId,
      sku: r.sku ?? undefined,
      hidden: r.hidden,
      dealerPrice: r.dealerPrice ?? undefined,
      minQuantity: r.minQuantity ?? undefined,
      featured: r.featured,
      dealerNote: r.dealerNote ?? undefined,
      saleStarts: iso(r.saleStarts),
      saleEnds: iso(r.saleEnds),
    })),
  [],
);

// ---------------------------------------------------------------- Promotions & discount codes

export type Promotion = {
  id: string;
  title: string;
  summary?: string;
  imageUrl?: string;
  startsAt?: string;
  endsAt?: string;
  /** 0 for showcase-only promotions. */
  percentOff: number;
  brands: string[];
  categories: string[];
  skus: string[];
};

const activePromotions = cached(
  "promotions",
  async (): Promise<Promotion[]> =>
    (await db().select().from(promotions).where(eq(promotions.active, true)).orderBy(asc(promotions.sortOrder), desc(promotions.createdAt))).map((r) => ({
      id: r.id,
      title: r.title,
      summary: r.summary ?? undefined,
      imageUrl: r.imageUrl ?? undefined,
      startsAt: iso(r.startsAt),
      endsAt: iso(r.endsAt),
      percentOff: typeof r.percentOff === "number" && r.percentOff > 0 && r.percentOff <= 90 ? r.percentOff : 0,
      brands: r.brands,
      categories: r.categories,
      skus: r.skus,
    })),
  [],
);

/**
 * Promotions that are on and haven't ended (including ones scheduled to start later).
 * Never includes discount codes: codes are private and only work if an admin hands one out.
 */
export async function getPromotions(): Promise<Promotion[]> {
  const now = Date.now();
  return (await activePromotions()).filter((p) => !p.endsAt || Date.parse(p.endsAt) > now);
}

export type DiscountCodeDoc = {
  id: string;
  code: string;
  description?: string;
  type: "percent" | "amount";
  value: number;
  startsAt?: string;
  endsAt?: string;
  minSubtotal?: number;
  maxUses?: number;
  maxUsesPerDealer?: number;
  brands: string[];
  categories: string[];
  skus: string[];
};

/**
 * Look up a code (case-insensitive). Not cached: a code switched off or used up in Studio
 * must stop working at checkout immediately.
 */
export async function findDiscountCode(code: string): Promise<DiscountCodeDoc | null> {
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,30}$/.test(clean)) return null;
  try {
    const [d] = await db().select().from(discountCodes).where(and(eq(discountCodes.code, clean), eq(discountCodes.active, true))).limit(1);
    if (!d || (d.type !== "percent" && d.type !== "amount") || !(d.value > 0)) return null;
    return {
      id: d.id,
      code: d.code,
      description: d.description ?? undefined,
      type: d.type,
      value: d.value,
      startsAt: iso(d.startsAt),
      endsAt: iso(d.endsAt),
      minSubtotal: d.minSubtotal ?? undefined,
      maxUses: d.maxUses ?? undefined,
      maxUsesPerDealer: d.maxUsesPerDealer ?? undefined,
      brands: d.brands,
      categories: d.categories,
      skus: d.skus,
    };
  } catch (err) {
    console.error("Discount code lookup failed", err);
    return null;
  }
}

// ---------------------------------------------------------------- Custom plugins

export type CustomPlugin = {
  id: string;
  name: string;
  kind: "app" | "script";
  /** The program: HTML for apps, an HTML snippet for site scripts. */
  code: string;
  slug?: string;
  menuLabel?: string;
  menuIcon?: string;
  showAsPage: boolean;
  embeds: ("inventory" | "product")[];
  audience: "all" | "admins";
  height: number;
  shareProfile: boolean;
  scriptScope: "portal" | "all";
};

/**
 * Turned-on custom plugins. Site scripts are only returned once the admin has acknowledged
 * that they run with full access.
 */
export const getCustomPlugins = cached(
  "custom-plugins",
  async (): Promise<CustomPlugin[]> => {
    const rows = await db().select().from(customPlugins).where(eq(customPlugins.enabled, true));
    const out: CustomPlugin[] = [];
    for (const r of rows) {
      const kind = r.kind === "script" ? "script" : "app";
      if (kind === "script" && !r.acknowledged) continue;
      if (!r.code.trim() || r.code.length > MAX_PLUGIN_BYTES) continue;
      out.push({
        id: r.id,
        name: r.name || "Plugin",
        kind,
        code: r.code,
        slug: r.slug && /^[a-z0-9-]+$/.test(r.slug) ? r.slug : undefined,
        menuLabel: r.menuLabel?.trim() || undefined,
        menuIcon: r.menuIcon || undefined,
        showAsPage: r.showAsPage,
        embeds: r.embeds.filter((e): e is "inventory" | "product" => e === "inventory" || e === "product"),
        audience: r.audience === "admins" ? "admins" : "all",
        height: Math.min(4000, Math.max(100, r.height)),
        shareProfile: r.shareProfile,
        scriptScope: r.scriptScope === "all" ? "all" : "portal",
      });
    }
    return out;
  },
  [],
);
