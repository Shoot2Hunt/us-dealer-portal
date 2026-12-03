import { defineArrayMember, defineField, defineType } from "sanity";
import { BellIcon } from "@sanity/icons/Bell";
import { EnvelopeIcon } from "@sanity/icons/Envelope";
import { SparklesIcon } from "@sanity/icons/Sparkles";
import { MenuItemRow } from "../components/menu-item-row";
import { BODY_FONTS, CORNER_STYLES, HEADING_FONTS, THEME_PRESETS } from "../../lib/theme";
import { CONTACT_TOPICS } from "../../lib/contact";

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
/** A custom-theme color, only shown when "Custom colors…" is picked. */
const customColor = (name: string, title: string, description: string) =>
  defineField({
    name,
    title,
    description: `${description} A hex color like #b4532a.`,
    type: "string",
    hidden: ({ parent }) => (parent as { preset?: string } | undefined)?.preset !== "custom",
    validation: (r) => r.regex(HEX_COLOR, { name: "hex color" }).error("Use a 6-digit hex color, e.g. #b4532a"),
  });

/** Icons admins can put next to header links. Keys map to Iconify classes in the portal. */
export const NAV_ICONS = [
  { title: "None", value: "" },
  { title: "Boxes (inventory)", value: "boxes" },
  { title: "Receipt (orders)", value: "receipt" },
  { title: "Document", value: "file" },
  { title: "Question", value: "help" },
  { title: "Phone", value: "phone" },
  { title: "Truck (shipping)", value: "truck" },
  { title: "Tag (deals)", value: "tag" },
  { title: "Star", value: "star" },
  { title: "Info", value: "info" },
  { title: "Percent (promotions)", value: "percent" },
  { title: "Wallet (billing)", value: "wallet" },
];

const linkFields = [
  defineField({ name: "label", type: "string", validation: (r) => r.required().max(40) }),
  defineField({
    name: "href",
    title: "Link",
    description: "A portal path like /inventory or /p/shipping, or a full https:// address.",
    type: "string",
    validation: (r) =>
      r.required().custom((v) => (!v || v.startsWith("/") || /^https?:\/\//.test(v) || v.startsWith("mailto:") || v.startsWith("tel:") ? true : "Start with /, https://, mailto: or tel:")),
  }),
];

// ---------------------------------------------------------------- Appearance

export const themeSettings = defineType({
  name: "themeSettings",
  title: "Theme",
  type: "document",
  fields: [
    defineField({
      name: "preset",
      title: "Color theme",
      type: "string",
      initialValue: "rust",
      options: {
        list: [...Object.entries(THEME_PRESETS).map(([value, p]) => ({ title: p.title, value })), { title: "Custom colors…", value: "custom" }],
        layout: "radio",
      },
    }),
    customColor("customAccent", "Accent color", "Buttons, links and highlights."),
    customColor("customInk", "Dark color", "Header, footer and text. Keep it dark so white text stays readable."),
    customColor("customGold", "Highlight color", "Used sparingly, e.g. the Admin link."),
    defineField({
      name: "headingFont",
      title: "Heading font",
      type: "string",
      initialValue: "montserrat",
      options: { list: Object.entries(HEADING_FONTS).map(([value, title]) => ({ title, value })) },
    }),
    defineField({
      name: "bodyFont",
      title: "Body font",
      type: "string",
      initialValue: "roboto",
      options: { list: Object.entries(BODY_FONTS).map(([value, title]) => ({ title, value })) },
    }),
    defineField({
      name: "corners",
      title: "Corners",
      type: "string",
      initialValue: "rounded",
      options: { list: Object.entries(CORNER_STYLES).map(([value, c]) => ({ title: c.title, value })), layout: "radio", direction: "horizontal" },
    }),
  ],
  preview: { prepare: () => ({ title: "Theme" }) },
});

// ---------------------------------------------------------------- Header

/** Built-in portal pages offered in the link picker. Keep in sync with PORTAL_PAGES in src/sanity/content.ts. */
export const PORTAL_PAGES = [
  { title: "Inventory", value: "/inventory" },
  { title: "Orders", value: "/orders" },
  { title: "Promotions", value: "/promotions" },
  { title: "Billing", value: "/billing" },
  { title: "Cart", value: "/cart" },
  { title: "My account", value: "/account" },
  { title: "Contact us", value: "/contact" },
];

/** Colors offered for header sections. Keys map to classes in src/components/header-sections.tsx. */
const SECTION_COLORS = [
  { title: "Accent", value: "accent" },
  { title: "Dark", value: "dark" },
  { title: "Gold", value: "gold" },
  { title: "Green", value: "green" },
  { title: "Red", value: "red" },
  { title: "Blue", value: "blue" },
];

const isKind = (kind: string) => ({ parent }: { parent?: unknown }) => (parent as { kind?: string } | undefined)?.kind !== kind;

/** Shopify-style link picker: one of your Pages, a built-in portal page, or any web address. */
export const menuLink = defineType({
  name: "menuLink",
  title: "Link",
  type: "object",
  options: { collapsible: false },
  fields: [
    defineField({
      name: "kind",
      title: "Links to",
      type: "string",
      initialValue: "portal",
      options: {
        list: [
          { title: "Portal page", value: "portal" },
          { title: "One of your Pages", value: "page" },
          { title: "Web address", value: "url" },
        ],
        layout: "radio",
        direction: "horizontal",
      },
    }),
    defineField({ name: "path", title: "Portal page", type: "string", options: { list: PORTAL_PAGES }, hidden: isKind("portal") }),
    defineField({
      name: "page",
      title: "Page",
      description: "Made in Content → Pages.",
      type: "reference",
      to: [{ type: "page" }],
      hidden: isKind("page"),
    }),
    defineField({
      name: "url",
      title: "Web address",
      description: "https://…, mailto:… or tel:…, or a portal path like /inventory?brand=shoot2hunt.",
      type: "string",
      hidden: isKind("url"),
      validation: (r) =>
        r.custom((v) => (!v || v.startsWith("/") || /^https:\/\//.test(v) || v.startsWith("mailto:") || v.startsWith("tel:") ? true : "Start with https://, mailto:, tel: or /")),
    }),
  ],
});

/** "Portal page: Inventory", "Page: FAQ", "https://…" for list previews. */
const linkSummary = (kind?: string, path?: string, pageTitle?: string, url?: string) =>
  kind === "page" ? (pageTitle ? `Page: ${pageTitle}` : "Page: (not picked)")
  : kind === "url" ? url || "(no address)"
  : PORTAL_PAGES.find((p) => p.value === path)?.title ?? "(no page picked)";

const linkPreview = {
  select: { title: "label", kind: "link.kind", path: "link.path", pageTitle: "link.page.title", url: "link.url" },
  prepare: ({ title, kind, path, pageTitle, url }: Record<string, string | undefined>) => ({ title, subtitle: `→ ${linkSummary(kind, path, pageTitle, url)}` }),
};

type MenuRow = { _key?: string; nested?: boolean };

/** Does the menu item at this field path have dropdown links (nested items right after it)? */
function hasDropdown(ctx: { document?: unknown; path?: unknown[] }): boolean {
  const key = (ctx.path?.[1] as { _key?: string } | undefined)?._key;
  const menu = ((ctx.document as { menu?: MenuRow[] } | undefined)?.menu ?? []) as MenuRow[];
  const i = menu.findIndex((m) => m._key === key);
  return i >= 0 && menu[i + 1]?.nested === true;
}

/**
 * One row of the header menu. The menu is a single flat list, so Studio's drag and drop can
 * move any item anywhere; `nested` puts an item in the dropdown of the nearest top-level item
 * above it (set by dragging the nesting handle, see components/menu-item-row.tsx).
 */
const menuItem = defineArrayMember({
  type: "object",
  name: "menuItem",
  title: "Menu item",
  components: { item: MenuItemRow },
  fields: [
    defineField({ name: "label", type: "string", validation: (r) => r.required().max(40) }),
    defineField({
      name: "link",
      type: "menuLink",
      description: "Optional for an item with dropdown links: it then just opens the dropdown.",
      validation: (r) =>
        r.custom((link, ctx) => {
          const nested = (ctx.parent as MenuRow | undefined)?.nested === true;
          if (link || (!nested && hasDropdown(ctx))) return true;
          return nested ? "Pick where this dropdown link goes" : "Pick where it links to, or nest items under it to make a dropdown";
        }),
    }),
    defineField({ name: "icon", type: "string", options: { list: NAV_ICONS }, hidden: ({ parent }) => (parent as MenuRow | undefined)?.nested === true }),
    defineField({
      name: "description",
      title: "Small text under the label (optional)",
      type: "string",
      hidden: ({ parent }) => (parent as MenuRow | undefined)?.nested !== true,
      validation: (r) => r.max(80),
    }),
    defineField({
      name: "nested",
      title: "Dropdown link",
      description: "Shown in the dropdown of the menu item above it. You can also drag the handle on the left of the row.",
      type: "boolean",
      initialValue: false,
    }),
  ],
  preview: {
    select: { ...linkPreview.select, nested: "nested" },
    prepare: ({ title, kind, path, pageTitle, url, nested }: Record<string, string | undefined> & { nested?: boolean }) => ({
      title,
      subtitle: `${nested ? "Dropdown link · " : ""}${kind ? `→ ${linkSummary(kind, path, pageTitle, url)}` : "Opens its dropdown"}`,
    }),
  },
});

// Fields every header section has.
const sectionShown = defineField({ name: "enabled", title: "Shown", type: "boolean", initialValue: true });
const sectionPosition = (initial: "above" | "below") =>
  defineField({
    name: "position",
    type: "string",
    initialValue: initial,
    options: { list: [{ title: "Above the header", value: "above" }, { title: "Below the header", value: "below" }], layout: "radio", direction: "horizontal" },
  });
const sectionColor = (initial: string) =>
  defineField({ name: "color", type: "string", initialValue: initial, options: { list: SECTION_COLORS, layout: "radio", direction: "horizontal" } });
const sectionSchedule = [
  defineField({ name: "startsAt", title: "Show from (optional)", type: "datetime", fieldset: "schedule" }),
  defineField({ name: "endsAt", title: "Show until (optional)", type: "datetime", fieldset: "schedule" }),
];
const sectionFieldsets = [{ name: "schedule", title: "Schedule", options: { columns: 2, collapsible: true, collapsed: true } }];
const offPrefix = (enabled?: boolean) => (enabled === false ? "(hidden) " : "");

const announcementSection = defineArrayMember({
  type: "object",
  name: "announcementSection",
  title: "Announcement bar",
  icon: BellIcon,
  fieldsets: sectionFieldsets,
  fields: [
    sectionShown,
    defineField({ name: "message", type: "string", validation: (r) => r.required().max(140) }),
    defineField({ name: "linkLabel", title: "Link text (optional)", description: "e.g. Shop now", type: "string", validation: (r) => r.max(30) }),
    defineField({ name: "link", type: "menuLink", hidden: ({ parent }) => !(parent as { linkLabel?: string } | undefined)?.linkLabel }),
    sectionColor("accent"),
    defineField({ name: "dismissible", title: "Dealers can close it", type: "boolean", initialValue: false }),
    sectionPosition("above"),
    ...sectionSchedule,
  ],
  preview: {
    select: { message: "message", enabled: "enabled", position: "position" },
    prepare: ({ message, enabled, position }) => ({ title: `${offPrefix(enabled)}${message ?? "Announcement"}`, subtitle: `Announcement bar · ${position === "below" ? "below" : "above"} header`, media: BellIcon }),
  },
});

const contactSection = defineArrayMember({
  type: "object",
  name: "contactSection",
  title: "Contact bar",
  icon: EnvelopeIcon,
  fields: [
    sectionShown,
    defineField({ name: "phone", description: "Leave blank to use the support phone from Portal settings.", type: "string" }),
    defineField({ name: "email", description: "Leave blank to use the support email from Portal settings.", type: "string" }),
    defineField({ name: "note", title: "Extra text (optional)", description: "e.g. Mon–Fri 8am–5pm MT", type: "string", validation: (r) => r.max(80) }),
    defineField({
      name: "links",
      title: "Small links on the right (optional)",
      type: "array",
      validation: (r) => r.max(4),
      of: [
        defineArrayMember({
          type: "object",
          name: "contactLink",
          fields: [defineField({ name: "label", type: "string", validation: (r) => r.required().max(30) }), defineField({ name: "link", type: "menuLink", validation: (r) => r.required() })],
          preview: linkPreview,
        }),
      ],
    }),
    sectionColor("dark"),
    sectionPosition("above"),
  ],
  preview: {
    select: { phone: "phone", email: "email", enabled: "enabled" },
    prepare: ({ phone, email, enabled }) => ({ title: `${offPrefix(enabled)}Contact bar`, subtitle: [phone, email].filter(Boolean).join(" · ") || "Uses the support phone and email", media: EnvelopeIcon }),
  },
});

const promoSection = defineArrayMember({
  type: "object",
  name: "promoSection",
  title: "Promo banner",
  icon: SparklesIcon,
  fieldsets: sectionFieldsets,
  fields: [
    sectionShown,
    defineField({ name: "heading", type: "string", validation: (r) => r.required().max(80) }),
    defineField({ name: "text", type: "string", validation: (r) => r.max(200) }),
    defineField({ name: "buttonLabel", title: "Button text (optional)", type: "string", validation: (r) => r.max(30) }),
    defineField({ name: "link", title: "Button link", type: "menuLink", hidden: ({ parent }) => !(parent as { buttonLabel?: string } | undefined)?.buttonLabel }),
    defineField({ name: "image", title: "Background image (optional)", type: "image", options: { hotspot: true } }),
    sectionColor("dark"),
    sectionPosition("below"),
    ...sectionSchedule,
  ],
  preview: {
    select: { heading: "heading", enabled: "enabled", media: "image" },
    prepare: ({ heading, enabled, media }) => ({ title: `${offPrefix(enabled)}${heading ?? "Promo banner"}`, subtitle: "Promo banner", media: media ?? SparklesIcon }),
  },
});

export const headerSettings = defineType({
  name: "headerSettings",
  title: "Header",
  type: "document",
  groups: [
    { name: "menu", title: "Menu", default: true },
    { name: "sections", title: "Sections" },
    { name: "look", title: "Look" },
  ],
  fields: [
    defineField({
      name: "menu",
      title: "Menu",
      description:
        "Drag rows up and down to reorder. Drag the arrow handle on the left of a row to the right to nest it in the dropdown of the item above, or to the left to take it back out. Leave empty for the default: Inventory, Orders, Promotions.",
      type: "array",
      group: "menu",
      of: [menuItem],
      validation: (r) =>
        r.max(60).custom((items: MenuRow[] | undefined) => {
          const top = (items ?? []).filter((m) => !m.nested).length;
          if (top > 10) return "At most 10 top-level items";
          return items?.[0]?.nested ? "The first item can't be a dropdown link: there's no item above it to nest under" : true;
        }),
    }),
    defineField({ name: "showPages", title: "Also add Pages marked \"Link in the portal menu\"", type: "boolean", initialValue: true, group: "menu" }),
    defineField({ name: "showContact", title: "Add a Contact link", type: "boolean", initialValue: false, group: "menu" }),
    defineField({
      name: "links",
      title: "Old menu links",
      description: "From the previous header editor and still shown in the portal until you add items to Menu above. Recreate them there, then remove them here.",
      type: "array",
      group: "menu",
      // Only shown while it still has links in it.
      hidden: ({ value }) => !(Array.isArray(value) && value.length),
      of: [
        defineArrayMember({
          type: "object",
          name: "navLink",
          fields: [...linkFields, defineField({ name: "icon", type: "string", options: { list: NAV_ICONS } })],
          preview: { select: { title: "label", subtitle: "href" } },
        }),
      ],
    }),
    defineField({
      name: "sections",
      title: "Sections",
      description: "Bars and banners around the header. Use \"Add item\" to add one, drag to reorder, and switch off \"Shown\" to hide one without deleting it.",
      type: "array",
      group: "sections",
      of: [announcementSection, contactSection, promoSection],
      options: { insertMenu: { filter: false, showIcons: true } },
      validation: (r) => r.max(8),
    }),
    defineField({
      name: "style",
      title: "Header background",
      type: "string",
      group: "look",
      initialValue: "gradient",
      options: {
        list: [
          { title: "Dark gradient", value: "gradient" },
          { title: "Solid dark", value: "solid" },
          { title: "Accent color", value: "accent" },
        ],
        layout: "radio",
      },
    }),
    defineField({
      name: "menuAlign",
      title: "Menu position",
      type: "string",
      group: "look",
      description: "No longer used: the menu is always next to the logo, with brand logos centered and the cart on the right.",
      hidden: true,
      initialValue: "left",
      options: { list: [{ title: "Next to the logo", value: "left" }, { title: "Centered", value: "center" }, { title: "Right", value: "right" }], layout: "radio", direction: "horizontal" },
    }),
    defineField({ name: "showLogo", title: "Show logo", type: "boolean", initialValue: true, group: "look" }),
    defineField({ name: "sticky", title: "Keep header visible while scrolling", type: "boolean", initialValue: true, group: "look" }),
  ],
  preview: { prepare: () => ({ title: "Header" }) },
});

export const footerSettings = defineType({
  name: "footerSettings",
  title: "Footer",
  type: "document",
  fields: [
    defineField({ name: "tagline", type: "text", rows: 2, initialValue: "Wholesale ordering for authorized dealers, across all of our brands in one place." }),
    defineField({ name: "showBrands", title: "Show brand logos", type: "boolean", initialValue: true }),
    defineField({ name: "brandsHeading", title: "Brand logos heading", type: "string", initialValue: "Our brands" }),
    defineField({
      name: "columns",
      title: "Link columns",
      type: "array",
      validation: (r) => r.max(3),
      of: [
        defineArrayMember({
          type: "object",
          name: "column",
          fields: [
            defineField({ name: "title", type: "string", validation: (r) => r.required() }),
            defineField({
              name: "links",
              type: "array",
              of: [defineArrayMember({ type: "object", name: "footerLink", fields: linkFields, preview: { select: { title: "label", subtitle: "href" } } })],
            }),
          ],
        }),
      ],
    }),
    defineField({ name: "showPolicies", title: "Show the policy links (Terms, Privacy, Returns)", type: "boolean", initialValue: true }),
    defineField({ name: "showContact", title: "Show a Contact us link", type: "boolean", initialValue: true }),
    defineField({
      name: "social",
      title: "Social links",
      type: "array",
      of: [
        defineArrayMember({
          type: "object",
          name: "socialLink",
          fields: [
            defineField({
              name: "platform",
              type: "string",
              validation: (r) => r.required(),
              options: { list: ["facebook", "instagram", "youtube", "twitter", "linkedin", "website"].map((v) => ({ title: v === "twitter" ? "X / Twitter" : v[0]!.toUpperCase() + v.slice(1), value: v })) },
            }),
            defineField({ name: "url", type: "url", validation: (r) => r.required().uri({ scheme: ["https"] }) }),
          ],
          preview: { select: { title: "platform", subtitle: "url" } },
        }),
      ],
    }),
    defineField({ name: "copyright", description: "Use {year} for the current year. Leave blank for \"© {year} <portal name>. All rights reserved.\"", type: "string" }),
  ],
  preview: { prepare: () => ({ title: "Footer" }) },
});

// ---------------------------------------------------------------- Security

export const securitySettings = defineType({
  name: "securitySettings",
  title: "Security",
  type: "document",
  description: "Limits are enforced in the portal too, so values outside the allowed range are clamped.",
  fieldsets: [
    { name: "twoFactor", title: "Two-step verification" },
    { name: "sessions", title: "Sign-in" },
    { name: "passwords", title: "Passwords" },
    {
      name: "bots",
      title: "Bot protection (Google reCAPTCHA v3)",
      description:
        "Invisible spam and bot check on the public forms. Get keys at google.com/recaptcha/admin (choose reCAPTCHA v3, add your domain). The site key goes here; the secret key goes in the RECAPTCHA_SECRET_KEY environment variable in Vercel, never here.",
      options: { collapsible: true, collapsed: false },
    },
  ],
  fields: [
    defineField({
      name: "requireTwoFactorAdmins",
      title: "Require for admins",
      description: "Admins without it are sent to set it up before they can use the admin area.",
      type: "boolean",
      initialValue: false,
      fieldset: "twoFactor",
    }),
    defineField({ name: "requireTwoFactorDealers", title: "Require for dealers", type: "boolean", initialValue: false, fieldset: "twoFactor" }),
    defineField({
      name: "sessionDays",
      title: "Stay signed in for (days)",
      description: "1–30. Applies to new sign-ins.",
      type: "number",
      initialValue: 7,
      validation: (r) => r.required().integer().min(1).max(30),
      fieldset: "sessions",
    }),
    defineField({
      name: "maxLoginAttempts",
      title: "Wrong passwords before lockout",
      description: "3–10, per email address.",
      type: "number",
      initialValue: 5,
      validation: (r) => r.required().integer().min(3).max(10),
      fieldset: "sessions",
    }),
    defineField({
      name: "lockoutMinutes",
      title: "Lockout length (minutes)",
      description: "5–1440.",
      type: "number",
      initialValue: 15,
      validation: (r) => r.required().integer().min(5).max(1440),
      fieldset: "sessions",
    }),
    defineField({
      name: "passwordMinLength",
      title: "Minimum password length",
      description: "10–64.",
      type: "number",
      initialValue: 10,
      validation: (r) => r.required().integer().min(10).max(64),
      fieldset: "passwords",
    }),
    defineField({ name: "blockCommonPasswords", title: "Block common passwords", type: "boolean", initialValue: true, fieldset: "passwords" }),
    defineField({
      name: "recaptchaEnabled",
      title: "Turn on reCAPTCHA",
      description: "Stays off until both the site key below and RECAPTCHA_SECRET_KEY are set, so a missing key never locks people out.",
      type: "boolean",
      initialValue: false,
      fieldset: "bots",
    }),
    defineField({
      name: "recaptchaSiteKey",
      title: "Site key",
      description: "The public key from Google (starts with 6L…).",
      type: "string",
      fieldset: "bots",
      hidden: ({ parent }) => !(parent as { recaptchaEnabled?: boolean } | undefined)?.recaptchaEnabled,
      validation: (r) => r.regex(/^[\w-]{20,60}$/).error("Paste the site key exactly as Google shows it"),
    }),
    defineField({
      name: "recaptchaMinScore",
      title: "Strictness",
      description: "Google scores each visitor from 0.0 (bot) to 1.0 (person). Lower scores than this are blocked. 0.5 is Google's suggestion; raise it if spam gets through, lower it if real dealers are blocked.",
      type: "number",
      initialValue: 0.5,
      fieldset: "bots",
      hidden: ({ parent }) => !(parent as { recaptchaEnabled?: boolean } | undefined)?.recaptchaEnabled,
      options: { list: [0.3, 0.5, 0.7, 0.9].map((v) => ({ title: v === 0.3 ? "0.3 · relaxed" : v === 0.5 ? "0.5 · recommended" : v === 0.7 ? "0.7 · strict" : "0.9 · very strict", value: v })), layout: "radio", direction: "horizontal" },
    }),
    defineField({
      name: "recaptchaForms",
      title: "Protect these forms",
      type: "array",
      of: [{ type: "string" }],
      initialValue: ["login", "requestAccess", "forgotPassword", "contact"],
      fieldset: "bots",
      hidden: ({ parent }) => !(parent as { recaptchaEnabled?: boolean } | undefined)?.recaptchaEnabled,
      options: {
        list: [
          { title: "Sign in", value: "login" },
          { title: "Request access", value: "requestAccess" },
          { title: "Forgot password", value: "forgotPassword" },
          { title: "Contact", value: "contact" },
        ],
        layout: "grid",
      },
    }),
  ],
  preview: { prepare: () => ({ title: "Security" }) },
});

// ---------------------------------------------------------------- Plugins

const enabledToggle = defineField({ name: "enabled", title: "Turned on", type: "boolean", initialValue: false });
const hiddenUnlessOn = ({ parent }: { parent?: unknown }) => !(parent as { enabled?: boolean } | undefined)?.enabled;

export const pluginSettings = defineType({
  name: "pluginSettings",
  title: "Plugins",
  type: "document",
  fields: [
    defineField({
      name: "analytics",
      title: "Analytics & tracking",
      description: "Third-party tracking. Portal visit statistics are recorded separately and need no setup.",
      type: "object",
      options: { collapsible: true, collapsed: false },
      fields: [
        enabledToggle,
        defineField({ name: "ga4Id", title: "Google Analytics 4 measurement ID", description: "Looks like G-ABC123XYZ.", type: "string", hidden: hiddenUnlessOn, validation: (r) => r.regex(/^G-[A-Z0-9]{4,15}$/).error("Should look like G-ABC123XYZ") }),
        defineField({ name: "gtmId", title: "Google Tag Manager container ID", description: "Looks like GTM-ABC1234.", type: "string", hidden: hiddenUnlessOn, validation: (r) => r.regex(/^GTM-[A-Z0-9]{4,12}$/).error("Should look like GTM-ABC1234") }),
        defineField({ name: "metaPixelId", title: "Meta (Facebook) Pixel ID", description: "Numbers only.", type: "string", hidden: hiddenUnlessOn, validation: (r) => r.regex(/^\d{8,20}$/).error("Numbers only") }),
      ],
    }),
    defineField({
      name: "cookieConsent",
      title: "Cookie consent banner",
      description: "When on, analytics & tracking only load after the visitor accepts.",
      type: "object",
      options: { collapsible: true, collapsed: false },
      fields: [
        enabledToggle,
        defineField({ name: "message", type: "text", rows: 2, hidden: hiddenUnlessOn, initialValue: "We use cookies to understand how the portal is used and to improve it." }),
        defineField({ name: "acceptLabel", title: "Accept button", type: "string", hidden: hiddenUnlessOn, initialValue: "Accept" }),
        defineField({ name: "declineLabel", title: "Decline button", type: "string", hidden: hiddenUnlessOn, initialValue: "Decline" }),
        defineField({ name: "showPrivacyLink", title: "Link to the Privacy Policy", type: "boolean", hidden: hiddenUnlessOn, initialValue: true }),
      ],
    }),
    defineField({
      name: "maintenance",
      title: "Maintenance mode",
      description: "Dealers see this message instead of the portal. Admins can still sign in and use everything.",
      type: "object",
      options: { collapsible: true, collapsed: false },
      fields: [
        enabledToggle,
        defineField({ name: "title", type: "string", hidden: hiddenUnlessOn, initialValue: "We'll be right back" }),
        defineField({ name: "message", type: "text", rows: 3, hidden: hiddenUnlessOn, initialValue: "The dealer portal is down for scheduled maintenance. Please check back soon." }),
        defineField({ name: "until", title: "Expected back (optional)", type: "datetime", hidden: hiddenUnlessOn }),
      ],
    }),
  ],
  preview: { prepare: () => ({ title: "Plugins" }) },
});

// ---------------------------------------------------------------- Inbox

export const contactSubmission = defineType({
  name: "contactSubmission",
  title: "Contact message",
  type: "document",
  fields: [
    defineField({
      name: "status",
      type: "string",
      initialValue: "new",
      options: { list: [{ title: "New", value: "new" }, { title: "In progress", value: "in_progress" }, { title: "Resolved", value: "resolved" }], layout: "radio", direction: "horizontal" },
    }),
    defineField({ name: "internalNotes", title: "Internal notes", description: "Only visible here in Studio.", type: "text", rows: 3 }),
    defineField({ name: "submittedAt", title: "Received", type: "datetime", readOnly: true }),
    defineField({ name: "name", type: "string", readOnly: true }),
    defineField({ name: "email", type: "string", readOnly: true }),
    defineField({ name: "company", type: "string", readOnly: true }),
    defineField({ name: "phone", type: "string", readOnly: true }),
    defineField({ name: "topic", type: "string", readOnly: true, options: { list: [...CONTACT_TOPICS] } }),
    defineField({ name: "message", type: "text", rows: 8, readOnly: true }),
    defineField({ name: "isDealer", title: "Sent by a signed-in dealer", type: "boolean", readOnly: true }),
    defineField({ name: "page", title: "Sent from", type: "string", readOnly: true }),
    // Hashed IP for rate limiting only. Never shown.
    defineField({ name: "ipHash", type: "string", readOnly: true, hidden: true }),
  ],
  orderings: [{ title: "Newest first", name: "newest", by: [{ field: "submittedAt", direction: "desc" }] }],
  preview: {
    select: { name: "name", email: "email", topic: "topic", status: "status", at: "submittedAt" },
    prepare: ({ name, email, topic, status, at }) => ({
      title: `${status === "new" ? "● " : ""}${name ?? email ?? "Unknown"}`,
      subtitle: [CONTACT_TOPICS.find((t) => t.value === topic)?.title, at ? new Date(at).toLocaleString() : null].filter(Boolean).join(" · "),
    }),
  },
});
