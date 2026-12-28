import "server-only";
import { cache } from "react";
import { createClient } from "next-sanity";
import { apiVersion, dataset, projectId } from "./env";
import type { ThemeSettings } from "@/lib/theme";
import { BRANDS } from "@/lib/brands";
import { BRANDING } from "@/lib/branding";
import { getBrandRules, type BrandRules } from "@/lib/portal-data";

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
 * Every public settings document in one request (shared by all getters below and de-duplicated
 * per page render), so frequent refreshes cost one Sanity API call, not four.
 */
const settings = cache(async () =>
  (await q<{
    site: SiteSettings | null;
    theme: ThemeSettings | null;
    header: Partial<HeaderSettings> | null;
    footer: Partial<FooterSettings> | null;
  } | null>(`{
    "site": *[_id == "siteSettings"][0]{portalName, "logoUrl": logo.asset->url, loginMessage, requestAccessIntro, welcomeMessage, supportEmail, supportPhone},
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
    "footer": *[_id == "footerSettings"][0]{tagline, showBrands, brandsHeading, columns[]{title, links[]{label, href}}, showPolicies, showContact, social[]{platform, url}, copyright}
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

/** A brand: public fields from Sanity, plus its private dealer rules from Postgres (src/lib/portal-data.ts). */
export type Brand = {
  name: string;
  storeKey: string;
  active: boolean;
  logoUrl?: string;
  website?: string;
  footerLogoUrl?: string;
  color?: string;
  description?: string;
} & Partial<BrandRules>;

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

/** Portal settings, with the built-in branding (src/lib/branding.ts) for the name and support email when Studio leaves them empty. */
export async function getSiteSettings(): Promise<SiteSettings> {
  const site = (await settings())?.site ?? {};
  return {
    ...site,
    portalName: site.portalName?.trim() || BRANDING.portalName,
    supportEmail: site.supportEmail?.trim() || BRANDING.supportEmail,
  };
}

/**
 * The Brands in Studio that this portal sells (src/lib/brands.ts). Brand documents for other
 * stores, for example ones another portal shares this Sanity dataset with, are left out.
 */
export async function getBrands(): Promise<Brand[]> {
  const [brands, rules] = await Promise.all([
    q<Brand[]>(
      `*[_type == "brand" && storeKey in $keys] | order(sortOrder asc){name, storeKey, "active": coalesce(active, true), "logoUrl": logo.asset->url, "footerLogoUrl": footerLogo.asset->url, color, website, description}`,
      { keys: BRANDS.map((b) => b.key) },
    ),
    getBrandRules(),
  ]);
  return (brands ?? []).map((b) => ({ ...b, ...rules[b.storeKey] }));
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

/**
 * A page as it is in Studio right now, unpublished edits included, for the Preview button. Never
 * cached, and only for people who can edit content (the preview route checks). Takes the published id.
 */
export const getPageDraft = (id: string) => getDraft<Page>("page", `"id": _id, title, "slug": slug.current, format, body, html, css, showTitle`, id);

async function getDraft<T>(type: "page" | "post", fields: string, id: string): Promise<T | null> {
  if (projectId === "replaceme" || !/^[A-Za-z0-9._-]{1,128}$/.test(id) || id.startsWith("drafts.")) return null;
  try {
    return await sanity.fetch<T | null>(`*[_type == $type && _id == $id][0]{${fields}}`, { type, id }, { perspective: "drafts", cache: "no-store" });
  } catch (err) {
    console.error("Sanity draft fetch failed", err);
    return null;
  }
}

/** A blog post. `publishedAt` is always filled in: posts without a date use the day they were published. */
export type Post = Page & { publishedAt: string; author?: string; summary?: string; coverUrl?: string };
export type PostCard = Pick<Post, "id" | "title" | "slug" | "publishedAt" | "author" | "summary" | "coverUrl">;

const POST_DATE = `coalesce(publishedAt, _createdAt)`;
/** Published, and not dated later than now. */
const LIVE_POST = `_type == "post" && defined(slug.current) && dateTime(${POST_DATE}) <= dateTime(now())`;
const POST_CARD = `"id": _id, title, "slug": slug.current, "publishedAt": ${POST_DATE}, author, summary, "coverUrl": cover.asset->url`;

/** One page of the blog, newest first. */
export async function getPosts(page: number, size: number): Promise<{ posts: PostCard[]; total: number }> {
  const start = (page - 1) * size;
  return (
    (await q<{ posts: PostCard[]; total: number } | null>(
      `{"posts": *[${LIVE_POST}] | order(${POST_DATE} desc)[$start...$end]{${POST_CARD}}, "total": count(*[${LIVE_POST}])}`,
      { start, end: start + size },
    )) ?? { posts: [], total: 0 }
  );
}

/** Whether dealers have anything to read at /blog. */
export async function hasPosts(): Promise<boolean> {
  return ((await q<number | null>(`count(*[${LIVE_POST}][0...1])`)) ?? 0) > 0;
}

export async function getPost(slug: string): Promise<Post | null> {
  return q<Post | null>(`*[${LIVE_POST} && slug.current == $slug][0]{${POST_CARD}, format, body, html, css}`, { slug });
}

/** A blog post with its unpublished edits, whatever its date. */
export const getPostDraft = (id: string) => getDraft<Post>("post", `${POST_CARD}, format, body, html, css`, id);

export async function getFooterPages(): Promise<{ title: string; slug: string }[]> {
  return (await q<{ title: string; slug: string }[]>(`*[_type == "page" && showInFooter == true] | order(title asc){title, "slug": slug.current}`)) ?? [];
}

// --- Appearance ---

export async function getThemeSettings(): Promise<ThemeSettings> {
  return (await settings())?.theme ?? {};
}

export type NavLink = { label: string; href: string; icon?: string; description?: string; children?: NavLink[] };

/** Built-in portal pages the Studio link picker offers (PORTAL_PAGES in schemaTypes/site.ts). */
const PORTAL_PAGES = new Set(["/inventory", "/orders", "/promotions", "/blog", "/billing", "/cart", "/account", "/contact"]);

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
