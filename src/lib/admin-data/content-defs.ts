import { BRAND_OPTIONS } from "../brands";
import { NAV_ICONS } from "../nav-icons";
import { isHexColor } from "../rich-text";
import { BODY_FONTS, CORNER_STYLES, HEADING_FONTS, THEME_PRESETS } from "../theme";
import type { CollectionDef, Field, Values } from "./defs";

/**
 * Public content kept in Sanity (announcements, brands, pages, portal settings and the look of
 * the portal), edited at /admin with the same forms as everything else. Each key is the Sanity
 * document type, and fields match src/sanity/schemaTypes, so Studio can still open the same
 * documents. Reads and writes: content-records.ts.
 *
 * Only types are imported from defs.ts: that file imports this one.
 */

/** defs.ts cleanField, handed to `custom` fields so they can check their parts with it. */
export type CleanField = (f: Field, raw: unknown) => [unknown, string?];

const obj = (v: unknown): Values => (v && typeof v === "object" && !Array.isArray(v) ? (v as Values) : {});
const HEX = /^#[0-9a-fA-F]{6}$/;
const LINK = /^(\/(?!\/)|https?:\/\/|mailto:|tel:)/;
const newKey = () => Math.random().toString(16).slice(2, 14).padEnd(12, "0");
export const keyOf = (v: Values) => (typeof v._key === "string" && /^[\w-]{1,64}$/.test(v._key) ? v._key : newKey());

// ---------------------------------------------------------------- Links

/** Built-in pages offered by the link picker. Same list as PORTAL_PAGES in src/sanity/content.ts. */
export const LINK_PAGES = [
  { title: "Inventory", value: "/inventory" },
  { title: "Orders", value: "/orders" },
  { title: "Promotions", value: "/promotions" },
  { title: "Blog", value: "/blog" },
  { title: "Billing", value: "/billing" },
  { title: "Cart", value: "/cart" },
  { title: "My account", value: "/account" },
  { title: "Contact us", value: "/contact" },
];

/** One of the admin's own pages, for the link picker. */
export type LinkPage = { id: string; title: string; slug: string };

/** A product category is linked as the inventory page filtered to it, kept as a plain address. */
export const categoryHref = (slug: string) => `/inventory?cat=${encodeURIComponent(slug)}`;
export function categoryOf(href: unknown): string | null {
  const m = typeof href === "string" ? href.match(/^\/inventory\?cat=([^&,#]+)$/) : null;
  try {
    return m ? decodeURIComponent(m[1]!) : null;
  } catch {
    return null;
  }
}

/** Footer links are kept as addresses: these turn one into what the link picker works with, and back. */
export function hrefToLink(href: unknown, pages: LinkPage[]): Values | null {
  if (typeof href !== "string" || !href) return null;
  if (LINK_PAGES.some((p) => p.value === href)) return { kind: "portal", path: href };
  const page = pages.find((p) => `/p/${p.slug}` === href);
  return page ? { kind: "page", page: { _type: "reference", _ref: page.id } } : { kind: "url", url: href };
}
export function linkToHref(link: Values | null, pages: LinkPage[]): string {
  if (link?.kind === "url") return String(link.url ?? "");
  if (link?.kind === "page") {
    const page = pages.find((p) => p.id === obj(link.page)._ref);
    return page ? `/p/${page.slug}` : "";
  }
  return String(link?.path ?? "");
}

/** A link picker's value (Sanity's menuLink). Null when nothing is picked. */
export function cleanLink(raw: unknown): [Values | null, string?] {
  const l = obj(raw);
  const base = { _type: "menuLink", kind: l.kind };
  if (l.kind === "page") {
    const ref = obj(l.page)._ref;
    return typeof ref === "string" && /^[\w-]{1,128}$/.test(ref) ? [{ ...base, page: { _type: "reference", _ref: ref } }] : [null];
  }
  if (l.kind === "url") {
    const url = typeof l.url === "string" ? l.url.trim() : "";
    if (!url) return [null];
    // The portal drops http:// and // links (resolveLink), so don't accept them here.
    return /^(\/(?!\/)|https:\/\/|mailto:|tel:)/.test(url) && url.length <= 2000 ? [{ ...base, url }] : [null, "Start the address with https://, mailto:, tel: or /"];
  }
  return LINK_PAGES.some((p) => p.value === l.path) ? [{ ...base, kind: "portal", path: l.path }] : [null];
}
const linkField = (title: string, extra: Partial<Field> = {}): Field => ({ name: "link", title, type: "custom", ui: "link", clean: cleanLink, ...extra }) as Field;

/** Check a group of fields, leaving out blank ones as Sanity does. */
function cleanGroup(fields: Field[], raw: Values, cleanField: CleanField): [Values, string?] {
  const out: Values = {};
  let error: string | undefined;
  for (const f of fields) {
    const [v, e] = cleanField(f, raw[f.name]);
    if (e && !f.hidden?.(raw)) error ??= `${f.title}: ${e}`;
    if (!e && v !== null && v !== undefined && !(Array.isArray(v) && !v.length)) out[f.name] = v;
  }
  return [out, error];
}

// ---------------------------------------------------------------- Header menu

const nested = (v: Values) => v.nested === true;
export const MENU_FIELDS: Field[] = [
  { name: "label", title: "Label", type: "string", required: true, max: 40 },
  linkField("Links to"),
  { name: "icon", title: "Icon", type: "select", options: NAV_ICONS.filter((i) => i.value), hidden: nested },
  { name: "description", title: "Small text under the label", type: "string", max: 80, hidden: (v) => !nested(v) },
];

/** One flat list: a `nested` item goes in the dropdown of the nearest top-level item above it. */
function cleanMenu(raw: unknown, cleanField: CleanField): [unknown, string?] {
  const rows = Array.isArray(raw) ? raw.map(obj) : [];
  if (rows.length > 60) return [rows, "At most 60 items"];
  let error: string | undefined;
  const out = rows.map((r, i) => {
    const [v, e] = cleanGroup(MENU_FIELDS, r, cleanField);
    const name = v.label ? `“${String(v.label)}”` : `Item ${i + 1}`;
    if (e) error ??= `${name}: ${e}`;
    if (i === 0 && nested(r)) error ??= "The first item can't be in a dropdown: there's nothing above it.";
    if (!v.link && (nested(r) || !rows[i + 1] || !nested(rows[i + 1]!))) error ??= `${name}: pick where it links to${nested(r) ? "" : ", or put items under it to make a dropdown"}.`;
    return { ...v, _key: keyOf(r), _type: "menuItem", nested: nested(r) };
  });
  if (out.filter((r) => !r.nested).length > 10) error ??= "At most 10 top-level items. Put some in dropdowns.";
  return [out, error];
}

// ---------------------------------------------------------------- Header sections

const COLORS = ["accent", "dark", "gold", "green", "red", "blue"].map((value) => ({ title: value[0]!.toUpperCase() + value.slice(1), value }));
const shown: Field = { name: "enabled", title: "Shown", type: "boolean", default: true };
const color = (def: string): Field => ({ name: "color", title: "Color", type: "select", options: COLORS, default: def, required: true, half: true });
const position = (def: string): Field => ({ name: "position", title: "Position", type: "select", options: [{ title: "Above the header", value: "above" }, { title: "Below the header", value: "below" }], default: def, required: true, half: true });
const schedule: Field[] = [
  { name: "startsAt", title: "Show from", type: "datetime", half: true },
  { name: "endsAt", title: "Show until", type: "datetime", half: true },
];

export const SECTION_TYPES: Record<string, { title: string; icon: string; name: (v: Values) => string; fields: Field[] }> = {
  announcementSection: {
    title: "Announcement bar",
    icon: "icon-[lucide--bell]",
    name: (v) => String(v.message ?? ""),
    fields: [
      shown,
      { name: "message", title: "Message", type: "string", required: true, max: 140 },      
      linkField("Link", { hidden: (v) => !v.linkLabel }),
      color("accent"), position("above"),
      { name: "dismissible", title: "Dealers can close it", type: "boolean" },
      ...schedule,
    ],
  },
  contactSection: {
    title: "Contact bar",
    icon: "icon-[lucide--phone]",
    name: (v) => [v.phone, v.email].filter(Boolean).join(" · ") || "Support phone and email",
    fields: [
      shown,
      { name: "phone", title: "Phone", description: "Blank uses the support phone from General settings.", type: "string", max: 40, half: true },
      { name: "email", title: "Email", description: "Blank uses the support email.", type: "string", max: 200, email: true, half: true },
      { name: "note", title: "Extra text", description: "Optional, e.g. Mon–Fri 8am–5pm MT.", type: "string", max: 80 },
      {
        name: "links", title: "Small links on the right", type: "rows", rowType: "contactLink", itemTitle: (r) => String(r.label || "New link"), max: 4,
        fields: [{ name: "label", title: "Label", type: "string", required: true, max: 30 }, linkField("Links to", { required: true })],
      },
      color("dark"), position("above"),
    ],
  },
  promoSection: {
    title: "Promo banner",
    icon: "icon-[lucide--sparkles]",
    name: (v) => String(v.heading ?? ""),
    fields: [
      shown,
      { name: "heading", title: "Heading", type: "string", required: true, max: 80 },
      { name: "text", title: "Text", type: "string", max: 200 },
      { name: "buttonLabel", title: "Button text", description: "Optional.", type: "string", max: 30 },
      linkField("Button link", { hidden: (v) => !v.buttonLabel }),
      { name: "image", title: "Background image", type: "image" },
      color("dark"), position("below"), ...schedule,
    ],
  },
};

function cleanSections(raw: unknown, cleanField: CleanField): [unknown, string?] {
  const rows = Array.isArray(raw) ? raw.map(obj) : [];
  if (rows.length > 8) return [rows, "At most 8 sections"];
  let error: string | undefined;
  const out = rows.flatMap((r) => {
    const type = SECTION_TYPES[String(r._type)];
    if (!type) return [];
    const [v, e] = cleanGroup(type.fields, r, cleanField);
    if (e) error ??= `${type.title}: ${e}`;
    if (typeof v.startsAt === "string" && typeof v.endsAt === "string" && v.endsAt <= v.startsAt) error ??= `${type.title}: “Show until” must be after “Show from”`;
    return [{ ...v, _key: keyOf(r), _type: r._type }];
  });
  return [out, error];
}

// ---------------------------------------------------------------- Page text

export const TEXT_STYLES = ["normal", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"];
export const TEXT_MARKS = ["strong", "em", "underline", "strike-through", "code"];
/** Where a link in page text may go. */
export const isTextLink = (href: unknown): href is string => typeof href === "string" && (LINK.test(href) || href.startsWith("#")) && href.length <= 2000;

/** Portable Text: only what the text editor makes. Anything else is refused rather than dropped. */
export function cleanBody(raw: unknown): [unknown, string?] {
  if (raw === null || raw === undefined) return [[]];
  if (!Array.isArray(raw)) return [[], "Not valid page text"];
  if (raw.length > 3000) return [raw, "This page is too long"];
  let error: string | undefined;
  const out = raw.map((b) => {
    const block = obj(b);
    if (block._type !== "block" || !Array.isArray(block.children)) error ??= "This page has something in it that can't be saved here. Edit it in Studio.";
    const markDefs = (Array.isArray(block.markDefs) ? block.markDefs.map(obj) : []).map((m) => {
      if (m._type === "textColor") {
        if (!isHexColor(m.color)) error ??= "A text color isn't valid. Use a 6-digit hex color, e.g. #b4532a";
        return { _key: keyOf(m), _type: "textColor", color: m.color };
      }
      if (m._type !== "link" || !isTextLink(m.href)) error ??= "A link's address isn't valid. Start it with https://, mailto:, tel: or /";
      return { _key: keyOf(m), _type: "link", href: m.href };
    });
    const known = new Set([...TEXT_MARKS, ...markDefs.map((m) => m._key)]);
    const children = (Array.isArray(block.children) ? block.children.map(obj) : []).map((c) => {
      if (c._type !== "span" || typeof c.text !== "string") error ??= "This page has something in it that can't be saved here. Edit it in Studio.";
      return { _key: keyOf(c), _type: "span", text: c.text, marks: (Array.isArray(c.marks) ? c.marks.map(String) : []).filter((m) => known.has(m)) };
    });
    return {
      _key: keyOf(block), _type: "block", children, markDefs,
      style: TEXT_STYLES.includes(String(block.style)) ? block.style : "normal",
      ...(block.listItem === "bullet" || block.listItem === "number" ? { listItem: block.listItem, level: Math.min(10, Math.max(1, Number(block.level) || 1)) } : {}),
    };
  });
  return [out, error];
}

// ---------------------------------------------------------------- Collections

const text = (v: unknown) => String(v ?? "");
const afterStart = (v: Values): Record<string, string> => (typeof v.startsAt === "string" && typeof v.endsAt === "string" && Date.parse(v.endsAt) <= Date.parse(v.startsAt) ? { endsAt: "Must be after the start" } : {});

const announcement: CollectionDef = {
  key: "announcement", title: "Announcements", singular: "Announcement", kind: "list", store: "sanity",
  canCreate: true, canDuplicate: true, canDelete: true,
  bulk: [{ id: "on", title: "Turn on", values: { active: true } }, { id: "off", title: "Turn off", values: { active: false } }],
  sections: [
    {
      fields: [
        { name: "title", title: "Title", type: "string", required: true, max: 120 },
        { name: "body", title: "Text", type: "text", rows: 3, max: 1000 },
        { name: "active", title: "Turned on", type: "boolean", default: true },
      ],
    },
    {
      title: "When it shows",
      fields: [
        { name: "startsAt", title: "Starts", description: "Blank shows it right away.", type: "datetime", half: true },
        { name: "endsAt", title: "Ends", description: "Blank shows it until you turn it off.", type: "datetime", half: true },
      ],
    },
  ],
  validate: afterStart,
  row: (v) => ({ title: text(v.title) || "Untitled" }),
  search: ["title", "body"],
};

const hexField = (name: string, title: string, description: string, custom = false): Field => ({
  name, title, description, type: "string", ui: "color", pattern: HEX, patternMessage: "Use a 6-digit hex color, e.g. #b4532a", hidden: custom ? (v) => v.preset !== "custom" : undefined,
});

const brand: CollectionDef = {
  key: "brand", title: "Brands", singular: "Brand", kind: "list", store: "sanity",
  canCreate: true, canDelete: true,
  sections: [
    {
      fields: [
        { name: "name", title: "Name", type: "string", required: true, max: 100 },
        { name: "storeKey", title: "Store", type: "select", required: true, options: BRAND_OPTIONS },
        { name: "active", title: "Show in portal", description: "Off hides all of this brand's products from dealers.", type: "boolean", default: true },
        { name: "website", title: "Website", description: "Linked from the footer. Blank uses the store's address.", type: "string", max: 500, pattern: /^https?:\/\/\S+$/, patternMessage: "Start with https://" },
        { name: "description", title: "Description", type: "text", rows: 3, max: 1000 },
      ],
    },
    {
      title: "Look",
      fields: [
        { name: "logo", title: "Logo", type: "image" },
        { name: "footerLogo", title: "Logo for dark backgrounds", description: "A light version for the header and footer. Blank uses the built-in one.", type: "image" },
        hexField("color", "Brand color", "This brand's tag on products."),
        { name: "sortOrder", title: "Position", description: "Lower numbers show first.", type: "number", integer: true, default: 0 },
      ],
    },
  ],
  row: (v) => ({ title: text(v.name) || "Brand" }),
  search: ["name", "storeKey"],
};

const isHtml = (v: Values) => v.format === "html";
const slugField = (description: string): Field => ({ name: "slug", title: "Address", description, type: "string", required: true, lower: true, max: 96, pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/, patternMessage: "Letters, numbers and single dashes only" });
const formatField: Field = { name: "format", title: "Write it with", type: "select", radio: true, default: "richText", options: [{ title: "Text editor", value: "richText" }, { title: "HTML & CSS", value: "html" }] };
const bodyField: Field = { name: "body", title: "Text", type: "custom", ui: "body", empty: [], clean: cleanBody, hidden: isHtml };
const htmlFields: Field[] = [
  { name: "html", title: "HTML", description: "Layout tags, classes, inline styles, images, video and YouTube, Vimeo or Google Maps embeds work. Scripts are removed.", type: "text", code: true, rows: 18, max: 200_000, hidden: (v) => !isHtml(v) },
  { name: "css", title: "CSS", description: "Only styles this page. The portal's colors are variables, e.g. var(--color-accent).", type: "text", code: true, rows: 12, max: 100_000, hidden: (v) => !isHtml(v) },
];

/** Where dealers open a page or blog post: this, then its address. */
export const SITE_PATHS: Partial<Record<string, string>> = { page: "/p/", post: "/blog/" };

const page: CollectionDef = {
  key: "page", title: "Pages", singular: "Page", kind: "list", store: "sanity", drafts: true,
  canCreate: true, canDuplicate: true, canDelete: true,
  sections: [
    {
      fields: [
        { name: "title", title: "Title", type: "string", required: true, max: 150 },
        slugField("The page is at /p/ followed by this. Changing it breaks links to the old address."),
      ],
    },
    {
      title: "Content",
      fields: [
        formatField,
        bodyField,
        { name: "showTitle", title: "Show the page title above the content", description: "Turn off if your HTML has its own heading.", type: "boolean", default: true, hidden: (v) => !isHtml(v) },
        ...htmlFields,
      ],
    },
    {
      title: "Links and search",
      fields: [
        { name: "showInNav", title: "Link in the header", type: "boolean" },
        { name: "showInFooter", title: "Link in the footer", type: "boolean" },
        { name: "description", title: "Search description", type: "string", max: 160 },
      ],
    },
  ],
  row: (v) => ({ title: text(v.title) || "Untitled" }),
  search: ["title", "slug"],
};

const post: CollectionDef = {
  key: "post", title: "Blog posts", singular: "Blog post", kind: "list", store: "sanity", drafts: true,
  canCreate: true, canDuplicate: true, canDelete: true,
  sections: [
    {
      fields: [
        { name: "title", title: "Title", type: "string", required: true, max: 150 },
        slugField("The post is at /blog/ followed by this. Changing it breaks links to the old address."),
        { name: "summary", title: "Summary", description: "A sentence or two, shown on the Blog page and above the post.", type: "text", rows: 3, max: 300 },
        { name: "cover", title: "Cover picture", description: "Shown on the Blog page and at the top of the post. Wide pictures work best.", type: "image" },
      ],
    },
    { title: "Content", fields: [formatField, bodyField, ...htmlFields] },
    {
      title: "Date and author",
      fields: [
        { name: "publishedAt", title: "Date", description: "Blank uses the day you publish it. With a later date, dealers see the post from then on, once it's published.", type: "datetime", half: true },
        { name: "author", title: "Author", description: "Optional. Shown next to the date.", type: "string", max: 80, half: true },
      ],
    },
  ],
  row: (v) => ({ title: text(v.title) || "Untitled" }),
  search: ["title", "slug", "summary", "author"],
};

const settings = (d: Pick<CollectionDef, "key" | "title" | "sections" | "validate">): CollectionDef => ({ ...d, singular: d.title, kind: "singleton", store: "sanity" });

const siteSettings = settings({
  key: "siteSettings", title: "General settings",
  sections: [
    {
      title: "Portal",
      fields: [
        { name: "portalName", title: "Portal name", description: "Page titles, the header and emails. Blank uses the built-in name.", type: "string", max: 100 },
        { name: "logo", title: "Logo", description: "Header, footer, sign-in page and emails. Blank uses the built-in one.", type: "image" },
        { name: "supportEmail", title: "Support email", description: "Blank uses the built-in address.", type: "string", max: 200, email: true },
        { name: "supportPhone", title: "Support phone", type: "string", max: 40 },
      ],
    },
    {
      title: "Messages",
      fields: [
        { name: "loginMessage", title: "On the sign-in page", type: "text", rows: 3, max: 1000 },
        { name: "requestAccessIntro", title: "On the request access page", type: "text", rows: 3, max: 1000 },
        { name: "welcomeMessage", title: "Welcome for signed-in dealers", type: "text", rows: 3, max: 1000 },
      ],
    },
  ],
});

const options = (o: Record<string, string>) => Object.entries(o).map(([value, title]) => ({ title, value }));
const themeSettings = settings({
  key: "themeSettings", title: "Theme",
  sections: [
    {
      title: "Color theme",
      fields: [
        { name: "preset", title: "Color theme", type: "select", ui: "themes", default: "rust", options: [...Object.entries(THEME_PRESETS).map(([value, p]) => ({ title: p.title, value })), { title: "Custom colors", value: "custom" }] },
        hexField("customAccent", "Accent color", "Buttons, links and highlights.", true),
        hexField("customInk", "Dark color", "Header, footer and text. Keep it dark so white text stays readable.", true),
        hexField("customGold", "Highlight color", "Used sparingly.", true),
      ],
    },
    {
      title: "Fonts and corners",
      fields: [
        { name: "headingFont", title: "Heading font", type: "select", required: true, default: "montserrat", options: options(HEADING_FONTS) },
        { name: "bodyFont", title: "Body font", type: "select", required: true, default: "roboto", options: options(BODY_FONTS) },
        { name: "corners", title: "Corners", type: "select", radio: true, default: "rounded", options: Object.entries(CORNER_STYLES).map(([value, c]) => ({ title: c.title, value })) },
      ],
    },
  ],
});

const plainLink: Field[] = [
  { name: "label", title: "Label", type: "string", required: true, max: 40 },
  { name: "href", title: "Link", type: "string", ui: "href", required: true, max: 2000, pattern: LINK, patternMessage: "Start with /, https://, mailto: or tel:" },
];
const linkTitle = (r: Values) => `${text(r.label) || "New link"}${r.href ? ` → ${text(r.href)}` : ""}`;

const headerSettings = settings({
  key: "headerSettings", title: "Header",
  sections: [
    {
      title: "Menu",
      description: "Drag items to reorder them, or use the arrows. Indent an item to put it in the dropdown of the one above. Left empty, the menu is Inventory, Orders and Promotions, plus Blog once there's a post.",
      fields: [
        { name: "menu", title: "Menu", type: "custom", ui: "menu", empty: [], clean: cleanMenu },
        { name: "showPages", title: "Add pages marked “Link in the header”", type: "boolean", default: true },
        { name: "showContact", title: "Add a Contact link", type: "boolean" },
        {
          name: "links", title: "Old menu links", description: "From an earlier editor. Shown only while the menu above is empty.", type: "rows", rowType: "navLink", itemTitle: linkTitle,
          hidden: (v) => !(Array.isArray(v.links) && v.links.length), fields: [...plainLink, { name: "icon", title: "Icon", type: "select", options: NAV_ICONS.filter((i) => i.value) }],
        },
      ],
    },
    { title: "Bars and banners", description: "Extra strips above or below the header, in this order.", fields: [{ name: "sections", title: "Sections", type: "custom", ui: "sections", empty: [], clean: cleanSections }] },
    {
      title: "Look",
      fields: [
        { name: "style", title: "Background", type: "select", radio: true, default: "gradient", options: [{ title: "Dark gradient", value: "gradient" }, { title: "Solid dark", value: "solid" }, { title: "Accent color", value: "accent" }] },
        { name: "showLogo", title: "Show logo", type: "boolean", default: true },
        { name: "sticky", title: "Keep visible while scrolling", type: "boolean", default: true },
      ],
    },
  ],
});

const footerSettings = settings({
  key: "footerSettings", title: "Footer",
  sections: [
    {
      title: "Text",
      fields: [
        { name: "tagline", title: "Tagline", description: "Blank uses “Wholesale ordering for authorized dealers, across all of our brands in one place.”", type: "text", rows: 2, max: 300 },
        { name: "copyright", title: "Copyright", description: "{year} becomes the current year. Blank uses “© {year}”, the portal name and “All rights reserved.”", type: "string", max: 200 },
      ],
    },
    {
      title: "Links",
      fields: [
        {
          name: "columns", title: "Link columns", description: "Up to 3.", type: "rows", rowType: "column", max: 3, itemTitle: (r) => text(r.title) || "New column",
          fields: [{ name: "title", title: "Title", type: "string", required: true, max: 60 }, { name: "links", title: "Links", type: "rows", rowType: "footerLink", itemTitle: linkTitle, fields: plainLink }],
        },
        { name: "showPolicies", title: "Policy links", description: "Terms, Privacy and Returns.", type: "boolean", default: true },
        { name: "showContact", title: "Contact us link", type: "boolean", default: true },
      ],
    },
    {
      title: "Brands and social",
      fields: [
        { name: "showBrands", title: "Show brand logos", type: "boolean", default: true },
        { name: "brandsHeading", title: "Brand logos heading", description: "Blank uses “Our brands”.", type: "string", max: 60, hidden: (v) => v.showBrands !== true },
        {
          name: "social", title: "Social links", type: "rows", rowType: "socialLink", max: 10, itemTitle: (r) => text(r.platform) || "New link",
          fields: [
            { name: "platform", title: "Site", type: "select", required: true, options: [["facebook", "Facebook"], ["instagram", "Instagram"], ["youtube", "YouTube"], ["twitter", "X / Twitter"], ["linkedin", "LinkedIn"], ["website", "Website"]].map(([value, title]) => ({ title: title!, value: value! })) },
            { name: "url", title: "Address", type: "string", required: true, max: 500, pattern: /^https:\/\/\S+$/, patternMessage: "Start with https://" },
          ],
        },
      ],
    },
  ],
});

export const CONTENT_COLLECTIONS = { announcement, brand, page, post, siteSettings, themeSettings, headerSettings, footerSettings };
export { brand, footerSettings, headerSettings, page, post, siteSettings, themeSettings };

// ---------------------------------------------------------------- Images

/** An uploaded image's address and Sanity's id for it say the same thing: each can be made from the other. */
export function assetIdFromUrl(url: unknown): string | null {
  const m = typeof url === "string" ? url.match(/^https:\/\/cdn\.sanity\.io\/images\/[\w-]+\/[\w-]+\/([\w]+-\d+x\d+)\.(\w+)(?:\?.*)?$/) : null;
  return m ? `image-${m[1]}-${m[2]}` : null;
}
export function urlFromAssetId(ref: unknown, project: string, dataset: string): string | null {
  const m = typeof ref === "string" ? ref.match(/^image-(\w+-\d+x\d+)-(\w+)$/) : null;
  return m ? `https://cdn.sanity.io/images/${project}/${dataset}/${m[1]}.${m[2]}` : null;
}

export const slugify = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 96).replace(/-+$/, "");
