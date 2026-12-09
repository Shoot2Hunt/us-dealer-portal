import "server-only";
import { cache } from "react";
import { createClient } from "next-sanity";
import { apiVersion, dataset, projectId } from "./env";
import type { ThemeSettings } from "@/lib/theme";
import { BRANDS } from "@/lib/brands";

/**
 * Reads go straight to Sanity's live API, not its CDN. The CDN keeps answers for 60s+,
 * which stacked on our own cache made Studio edits look stuck until a redeploy. Our
 * cache below (REVALIDATE + the "sanity" tag) is what keeps request volume low.
 */
export const sanity = createClient({
  projectId,
  dataset,
  apiVersion,
  useCdn: false,
  perspective: "published",
  token: process.env.SANITY_API_READ_TOKEN || undefined,
});

/**
 * Studio edits show up within this many seconds (one reload may still show the old
 * version while it refreshes). The /api/revalidate webhook makes it instant.
 */
const REVALIDATE = 30;

async function q<T>(query: string, params: Record<string, unknown> = {}): Promise<T> {
  if (projectId === "replaceme") return null as T;
  try {
    return await sanity.fetch<T>(query, params, { next: { revalidate: REVALIDATE, tags: ["sanity"] } });
  } catch (err) {
    console.error("Sanity fetch failed", err);
    return null as T;
  }
}

/** A Studio link picker (menuLink), with the picked Page's slug looked up. */
const LINK_PROJECTION = `kind, path, url, "pageSlug": page->slug.current`;

/**
 * Every settings document in one request (shared by all getters below and de-duplicated
 * per page render), so frequent refreshes cost one Sanity API call, not seven.
 */
const settings = cache(async () =>
  (await q<{
    site: SiteSettings | null;
    payment: Partial<PaymentSettings> | null;
    theme: ThemeSettings | null;
    header: Partial<HeaderSettings> | null;
    footer: Partial<FooterSettings> | null;
    security: (Partial<Omit<SecuritySettings, "recaptcha">> & { recaptchaEnabled?: boolean; recaptchaSiteKey?: string; recaptchaMinScore?: number; recaptchaForms?: unknown[] }) | null;
    plugins: { analytics?: Record<string, unknown>; cookieConsent?: Record<string, unknown>; maintenance?: Record<string, unknown> } | null;
  } | null>(`{
    "site": *[_id == "siteSettings"][0]{portalName, "logoUrl": logo.asset->url, loginMessage, requestAccessIntro, welcomeMessage, supportEmail, supportPhone},
    "payment": *[_id == "paymentSettings"][0],
    "theme": *[_id == "themeSettings"][0]{preset, customAccent, customInk, customGold, headingFont, bodyFont, corners},
    "header": *[_id == "headerSettings"][0]{
      showLogo, sticky, style, menuAlign, links[]{label, href, icon}, showPages, showContact,
      menu[]{label, icon, description, nested, link{${LINK_PROJECTION}}},
      sections[]{
        _type, _key, enabled, position, color, startsAt, endsAt,
        message, linkLabel, dismissible, heading, text, buttonLabel, "imageUrl": image.asset->url,
        phone, email, note, links[]{label, link{${LINK_PROJECTION}}},
        link{${LINK_PROJECTION}}
      }
    },
    "footer": *[_id == "footerSettings"][0]{tagline, showBrands, brandsHeading, columns[]{title, links[]{label, href}}, showPolicies, showContact, social[]{platform, url}, copyright},
    "security": *[_id == "securitySettings"][0],
    "plugins": *[_id == "pluginSettings"][0]{analytics, cookieConsent, maintenance}
  }`)) ?? null,
);

export type SiteSettings = {
  portalName?: string;
  logoUrl?: string;
  loginMessage?: string;
  requestAccessIntro?: string;
  welcomeMessage?: string;
  supportEmail?: string;
  supportPhone?: string;
};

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

export type ShippingRestriction = { categorySlug?: string; states?: string[]; message?: string };

export type Brand = {
  name: string;
  storeKey: string;
  active: boolean;
  logoUrl?: string;
  website?: string;
  footerLogoUrl?: string;
  color?: string;
  description?: string;
  notificationEmails?: string[];
  dealerDiscountPercent?: number;
  sotRequiredCategories?: string[];
  shippingRestrictions?: ShippingRestriction[];
};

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

export type Announcement = { _id: string; title: string; body?: string };
export type Page = {
  id: string;
  title: string;
  slug: string;
  /** "html" = written with HTML & CSS; anything else = the text editor (body). */
  format?: string;
  body?: unknown[];
  html?: string;
  css?: string;
  showTitle?: boolean;
};

export async function getSiteSettings(): Promise<SiteSettings> {
  return (
    (await settings())?.site ?? {}
  );
}

export async function getPaymentSettings(): Promise<PaymentSettings> {
  const s = (await settings())?.payment;
  return {
    enableCard: s?.enableCard ?? true,
    cardFeePercent: Math.min(10, Math.max(0, Number(s?.cardFeePercent ?? 3.5) || 0)),
    // Off until eCheck.Net is approved on the brands' Authorize.net accounts.
    enableAch: s?.enableAch ?? false,
    enableCheck: s?.enableCheck ?? true,
    allowSplit: s?.allowSplit ?? true,
    maxSplitParts: s?.maxSplitParts ?? 3,
    enableTerms: s?.enableTerms ?? true,
    checkDueDays: Math.min(120, Math.max(0, Math.round(Number(s?.checkDueDays ?? 14)) || 0)),
    checkPayableTo: s?.checkPayableTo,
    checkMailingAddress: s?.checkMailingAddress,
    checkoutNote: s?.checkoutNote,
  };
}

/**
 * The Brands in Studio that this portal sells (src/lib/brands.ts). Brand documents for other
 * stores, for example ones another portal shares this Sanity dataset with, are left out.
 */
export async function getBrands(): Promise<Brand[]> {
  return (
    (await q<Brand[]>(
      `*[_type == "brand" && storeKey in $keys] | order(sortOrder asc){name, storeKey, "active": coalesce(active, true), "logoUrl": logo.asset->url, "footerLogoUrl": footerLogo.asset->url, color, website, description, notificationEmails, dealerDiscountPercent, sotRequiredCategories, shippingRestrictions[]{categorySlug, states, message}}`,
      { keys: BRANDS.map((b) => b.key) },
    )) ?? []
  );
}

export async function getProductOverrides(): Promise<ProductOverride[]> {
  return (
    (await q<ProductOverride[]>(
      `*[_type == "productOverride"]{"storeKey": brand->storeKey, productId, variationId, sku, hidden, dealerPrice, saleStarts, saleEnds, minQuantity, featured, dealerNote}`,
    )) ?? []
  );
}

export async function getAnnouncements(): Promise<Announcement[]> {
  return (
    (await q<Announcement[]>(
      `*[_type == "announcement" && active == true && (!defined(startsAt) || startsAt <= now()) && (!defined(endsAt) || endsAt > now())] | order(_createdAt desc){_id, title, body}`,
    )) ?? []
  );
}

export async function getNavPages(): Promise<{ title: string; slug: string }[]> {
  return (await q<{ title: string; slug: string }[]>(`*[_type == "page" && showInNav == true]{title, "slug": slug.current}`)) ?? [];
}

export async function getPage(slug: string): Promise<Page | null> {
  return q<Page | null>(`*[_type == "page" && slug.current == $slug][0]{"id": _id, title, "slug": slug.current, format, body, html, css, showTitle}`, { slug });
}

export async function getFooterPages(): Promise<{ title: string; slug: string }[]> {
  return (await q<{ title: string; slug: string }[]>(`*[_type == "page" && showInFooter == true] | order(title asc){title, "slug": slug.current}`)) ?? [];
}

// --- Appearance ---

export async function getThemeSettings(): Promise<ThemeSettings> {
  return (await settings())?.theme ?? {};
}

export type NavLink = { label: string; href: string; icon?: string; description?: string; children?: NavLink[] };

/** Built-in portal pages the Studio link picker offers (PORTAL_PAGES in schemaTypes/site.ts). */
const PORTAL_PAGES = new Set(["/inventory", "/orders", "/promotions", "/billing", "/cart", "/account", "/contact"]);

type RawLink = { kind?: string; path?: string; url?: string; pageSlug?: string } | null | undefined;

/** Where a Studio link picker points, or undefined if it isn't filled in (or isn't safe). */
export function resolveLink(l: RawLink): string | undefined {
  if (!l) return undefined;
  if (l.kind === "page") return l.pageSlug && /^[a-z0-9-]+$/i.test(l.pageSlug) ? `/p/${l.pageSlug}` : undefined;
  if (l.kind === "url") {
    const u = l.url?.trim();
    // Same rule as the Studio validation; "//" would leave the site.
    return u && ((u.startsWith("/") && !u.startsWith("//")) || /^https:\/\//.test(u) || u.startsWith("mailto:") || u.startsWith("tel:")) ? u : undefined;
  }
  return l.path && PORTAL_PAGES.has(l.path) ? l.path : undefined;
}

export type SectionColor = "accent" | "dark" | "gold" | "green" | "red" | "blue";

export type HeaderSection = { key: string; position: "above" | "below"; color: SectionColor } & (
  | { type: "announcement"; message: string; link?: { label: string; href: string }; dismissible: boolean }
  | { type: "contact"; phone?: string; email?: string; note?: string; links: { label: string; href: string }[] }
  | { type: "promo"; heading: string; text?: string; button?: { label: string; href: string }; imageUrl?: string }
);

export type HeaderSettings = {
  showLogo: boolean;
  sticky: boolean;
  style: "gradient" | "solid" | "accent";
  menuAlign: "left" | "center" | "right";
  /** Empty means the built-in Inventory, Orders and Promotions links. */
  links: NavLink[];
  showPages: boolean;
  showContact: boolean;
  /** Shown and in schedule right now, in Studio order. */
  sections: HeaderSection[];
};

type RawSection = {
  _type?: string; _key?: string; enabled?: boolean; position?: string; color?: string; startsAt?: string; endsAt?: string;
  message?: string; linkLabel?: string; dismissible?: boolean; heading?: string; text?: string; buttonLabel?: string; imageUrl?: string;
  phone?: string; email?: string; note?: string; links?: { label?: string; link?: RawLink }[]; link?: RawLink;
};

const COLORS = new Set<SectionColor>(["accent", "dark", "gold", "green", "red", "blue"]);

function toSection(s: RawSection, now: number): HeaderSection | null {
  if (!s?._key || s.enabled === false) return null;
  if (s.startsAt && Date.parse(s.startsAt) > now) return null;
  if (s.endsAt && Date.parse(s.endsAt) <= now) return null;
  const color = COLORS.has(s.color as SectionColor) ? (s.color as SectionColor) : s._type === "announcementSection" ? "accent" : "dark";
  const base = { key: s._key, color, position: (s.position === "below" || (!s.position && s._type === "promoSection") ? "below" : "above") as "above" | "below" };
  const linked = (label?: string, link?: RawLink) => {
    const href = resolveLink(link);
    return label?.trim() && href ? { label: label.trim(), href } : undefined;
  };
  switch (s._type) {
    case "announcementSection":
      return s.message?.trim() ? { ...base, type: "announcement", message: s.message.trim(), link: linked(s.linkLabel, s.link), dismissible: s.dismissible === true } : null;
    case "contactSection":
      return {
        ...base, type: "contact", phone: s.phone?.trim() || undefined, email: s.email?.trim() || undefined, note: s.note?.trim() || undefined,
        links: (s.links ?? []).map((l) => linked(l?.label, l?.link)).filter((l): l is { label: string; href: string } => !!l),
      };
    case "promoSection":
      return s.heading?.trim()
        ? { ...base, type: "promo", heading: s.heading.trim(), text: s.text?.trim() || undefined, button: linked(s.buttonLabel, s.link), imageUrl: s.imageUrl?.startsWith("https://cdn.sanity.io/") ? s.imageUrl : undefined }
        : null;
    default:
      return null;
  }
}

export async function getHeaderSettings(): Promise<HeaderSettings> {
  const h = (await settings())?.header as
    | (Partial<Omit<HeaderSettings, "links" | "sections">> & {
        links?: NavLink[];
        menu?: { label?: string; icon?: string; description?: string; nested?: boolean; link?: RawLink }[];
        sections?: RawSection[];
      })
    | null
    | undefined;
  // Studio keeps the menu as one flat list: a "nested" row goes in the dropdown of the nearest
  // top-level row above it (a nested first row has no parent, so it's shown top-level).
  const tree: NavLink[] = [];
  for (const m of h?.menu ?? []) {
    const label = m?.label?.trim();
    if (!label) continue;
    const href = resolveLink(m.link);
    const parent = tree.at(-1);
    if (m.nested && parent) {
      if (href) (parent.children ??= []).push({ label, href, description: m.description?.trim() || undefined });
    } else {
      tree.push({ label, href: href ?? "", icon: m.icon || undefined });
    }
  }
  // An item needs somewhere to go: its own link or a dropdown.
  const menu = tree.filter((m) => m.href || m.children?.length);
  // Links from the old header editor still work until the new Menu has items.
  const legacy = (h?.links ?? []).filter((l) => l?.label && l?.href);
  const now = Date.now();
  return {
    showLogo: h?.showLogo ?? true,
    sticky: h?.sticky ?? true,
    style: h?.style === "solid" || h?.style === "accent" ? h.style : "gradient",
    menuAlign: h?.menuAlign === "center" || h?.menuAlign === "right" ? h.menuAlign : "left",
    links: menu.length ? menu : legacy,
    showPages: h?.showPages ?? true,
    showContact: h?.showContact ?? false,
    sections: (h?.sections ?? []).map((s) => toSection(s, now)).filter((s): s is HeaderSection => !!s),
  };
}

export type FooterSettings = {
  tagline: string;
  showBrands: boolean;
  brandsHeading: string;
  columns: { title: string; links: { label: string; href: string }[] }[];
  showPolicies: boolean;
  showContact: boolean;
  social: { platform: string; url: string }[];
  copyright?: string;
};

export async function getFooterSettings(): Promise<FooterSettings> {
  const f = (await settings())?.footer;
  return {
    tagline: f?.tagline ?? "Wholesale ordering for authorized dealers, across all of our brands in one place.",
    showBrands: f?.showBrands ?? true,
    brandsHeading: f?.brandsHeading || "Our brands",
    columns: (f?.columns ?? []).filter((c) => c?.title).map((c) => ({ title: c.title, links: (c.links ?? []).filter((l) => l?.label && l?.href) })),
    showPolicies: f?.showPolicies ?? true,
    showContact: f?.showContact ?? true,
    social: (f?.social ?? []).filter((s) => s?.platform && s?.url?.startsWith("https://")),
    copyright: f?.copyright || undefined,
  };
}

// --- Security ---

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

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

/**
 * Security policy from Studio. Every number is clamped to a safe range here, so a typo or
 * an unreachable Sanity can only ever fall back to the secure defaults.
 */
export async function getSecuritySettings(): Promise<SecuritySettings> {
  const s = (await settings())?.security;
  return {
    requireTwoFactorAdmins: s?.requireTwoFactorAdmins === true,
    requireTwoFactorDealers: s?.requireTwoFactorDealers === true,
    sessionDays: clamp(s?.sessionDays, 1, 30, 7),
    maxLoginAttempts: clamp(s?.maxLoginAttempts, 3, 10, 5),
    lockoutMinutes: clamp(s?.lockoutMinutes, 5, 1440, 15),
    passwordMinLength: clamp(s?.passwordMinLength, 10, 64, 10),
    blockCommonPasswords: s?.blockCommonPasswords !== false,
    recaptcha: {
      enabled: s?.recaptchaEnabled === true,
      siteKey: typeof s?.recaptchaSiteKey === "string" && /^[\w-]{20,60}$/.test(s.recaptchaSiteKey.trim()) ? s.recaptchaSiteKey.trim() : undefined,
      minScore: typeof s?.recaptchaMinScore === "number" ? Math.min(0.9, Math.max(0.1, s.recaptchaMinScore)) : 0.5,
      forms: Array.isArray(s?.recaptchaForms) ? s.recaptchaForms.filter((f: unknown): f is string => typeof f === "string") : ["login", "requestAccess", "forgotPassword", "contact"],
    },
  };
}

// --- Plugins ---

export type PluginSettings = {
  analytics: { enabled: boolean; ga4Id?: string; gtmId?: string; metaPixelId?: string };
  cookieConsent: { enabled: boolean; message: string; acceptLabel: string; declineLabel: string; showPrivacyLink: boolean };
  maintenance: { enabled: boolean; title: string; message: string; until?: string };
};

const ID_PATTERNS = { ga4Id: /^G-[A-Z0-9]{4,15}$/, gtmId: /^GTM-[A-Z0-9]{4,12}$/, metaPixelId: /^\d{8,20}$/ } as const;

export async function getPluginSettings(): Promise<PluginSettings> {
  const p = (await settings())?.plugins;
  const a = p?.analytics ?? {};
  const c = p?.cookieConsent ?? {};
  const m = p?.maintenance ?? {};
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  // IDs end up inside script URLs, so anything not matching the exact format is dropped.
  const id = (k: keyof typeof ID_PATTERNS) => {
    const v = str(a[k]);
    return v && ID_PATTERNS[k].test(v) ? v : undefined;
  };
  return {
    analytics: { enabled: a.enabled === true, ga4Id: id("ga4Id"), gtmId: id("gtmId"), metaPixelId: id("metaPixelId") },
    cookieConsent: {
      enabled: c.enabled === true,
      message: str(c.message) ?? "We use cookies to understand how the portal is used and to improve it.",
      acceptLabel: str(c.acceptLabel) ?? "Accept",
      declineLabel: str(c.declineLabel) ?? "Decline",
      showPrivacyLink: c.showPrivacyLink !== false,
    },
    maintenance: {
      enabled: m.enabled === true,
      title: str(m.title) ?? "We'll be right back",
      message: str(m.message) ?? "The dealer portal is down for scheduled maintenance. Please check back soon.",
      // Only a future time is worth showing ("Expected back …").
      until: ((u) => (u && Date.parse(u) > Date.now() ? u : undefined))(str(m.until)),
    },
  };
}

// --- Promotions & discount codes ---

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

/**
 * Promotions that are on and haven't ended (including ones scheduled to start later).
 * Never includes discount codes: codes are private and only work if an admin hands one out.
 */
export async function getPromotions(): Promise<Promotion[]> {
  const rows = await q<(Omit<Promotion, "percentOff" | "brands" | "categories" | "skus"> & Partial<Pick<Promotion, "percentOff" | "brands" | "categories" | "skus">>)[]>(
    `*[_type == "promotion" && active != false && (!defined(endsAt) || endsAt > now())] | order(sortOrder asc, _createdAt desc){
      "id": _id, title, summary, "imageUrl": image.asset->url, startsAt, endsAt, percentOff, brands, categories, skus
    }`,
  );
  return (rows ?? []).map((r) => ({
    ...r,
    percentOff: typeof r.percentOff === "number" && r.percentOff > 0 && r.percentOff <= 90 ? r.percentOff : 0,
    brands: r.brands ?? [],
    categories: r.categories ?? [],
    skus: r.skus ?? [],
  }));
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
  if (projectId === "replaceme") return null;
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,30}$/.test(clean)) return null;
  try {
    const d = await sanity.fetch<(Omit<DiscountCodeDoc, "brands" | "categories" | "skus"> & Partial<Pick<DiscountCodeDoc, "brands" | "categories" | "skus">>) | null>(
      `*[_type == "discountCode" && active != false && upper(code) == $code][0]{
        "id": _id, "code": upper(code), description, type, value, startsAt, endsAt, minSubtotal, maxUses, maxUsesPerDealer, brands, categories, skus
      }`,
      { code: clean },
      { cache: "no-store" },
    );
    if (!d || (d.type !== "percent" && d.type !== "amount") || !(d.value > 0)) return null;
    return { ...d, brands: d.brands ?? [], categories: d.categories ?? [], skus: d.skus ?? [] };
  } catch (err) {
    console.error("Sanity discount code lookup failed", err);
    return null;
  }
}

// --- Custom plugins (Studio → Settings → Custom plugins) ---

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

/** Uploaded programs are capped so one bad upload can't bloat every page. */
const MAX_PLUGIN_BYTES = 1_000_000;

async function pluginFile(url: string): Promise<string | null> {
  if (!url.startsWith("https://cdn.sanity.io/")) return null;
  try {
    const res = await fetch(url, { next: { revalidate: REVALIDATE, tags: ["sanity"] } });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > MAX_PLUGIN_BYTES ? null : text;
  } catch {
    return null;
  }
}

/**
 * Turned-on custom plugins with their code loaded. Site scripts are only returned once the
 * admin has acknowledged that they run with full access.
 */
export const getCustomPlugins = cache(async (): Promise<CustomPlugin[]> => {
  const rows =
    (await q<
      {
        id: string; name?: string; kind?: string; source?: string; code?: string; fileUrl?: string; fileExt?: string;
        slug?: string; menuLabel?: string; menuIcon?: string; showAsPage?: boolean; embeds?: string[]; audience?: string;
        height?: number; shareProfile?: boolean; scriptScope?: string; acknowledged?: boolean;
      }[]
    >(
      `*[_type == "customPlugin" && enabled == true]{
        "id": _id, name, kind, source, code, "fileUrl": file.asset->url, "fileExt": file.asset->extension,
        "slug": slug.current, menuLabel, menuIcon, showAsPage, embeds, audience, height, shareProfile, scriptScope, acknowledged
      }`,
    )) ?? [];

  const out: CustomPlugin[] = [];
  for (const r of rows) {
    const kind = r.kind === "script" ? "script" : "app";
    if (kind === "script" && r.acknowledged !== true) continue;
    let code = r.source === "paste" ? (r.code ?? "") : r.fileUrl ? ((await pluginFile(r.fileUrl)) ?? "") : "";
    // An uploaded .js file for a site script becomes a <script> block.
    if (kind === "script" && r.source !== "paste" && r.fileExt === "js") code = `<script>${code.replace(/<\/script/gi, "<\\/script")}</script>`;
    if (!code.trim() || code.length > MAX_PLUGIN_BYTES) continue;
    out.push({
      id: r.id,
      name: r.name ?? "Plugin",
      kind,
      code,
      slug: r.slug && /^[a-z0-9-]+$/.test(r.slug) ? r.slug : undefined,
      menuLabel: r.menuLabel?.trim() || undefined,
      menuIcon: r.menuIcon || undefined,
      showAsPage: r.showAsPage !== false,
      embeds: (r.embeds ?? []).filter((e): e is "inventory" | "product" => e === "inventory" || e === "product"),
      audience: r.audience === "admins" ? "admins" : "all",
      height: typeof r.height === "number" ? Math.min(4000, Math.max(100, r.height)) : 600,
      shareProfile: r.shareProfile === true,
      scriptScope: r.scriptScope === "all" ? "all" : "portal",
    });
  }
  return out;
});
