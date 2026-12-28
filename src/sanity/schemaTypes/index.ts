import { defineArrayMember, defineField, defineType } from "sanity";
import { footerSettings, headerSettings, menuLink, themeSettings } from "./site";
import { BRAND_OPTIONS } from "../../lib/brands";
import { CodeInput } from "../components/code-input";
import { PageFormInput } from "../components/page-preview";
import { TextColorAnnotation } from "../components/text-color";

export const siteSettings = defineType({
  name: "siteSettings",
  title: "Portal settings",
  type: "document",
  fields: [
    defineField({ name: "portalName", type: "string", initialValue: "Dealer Portal", validation: (r) => r.required() }),
    defineField({ name: "logo", type: "image" }),
    defineField({ name: "loginMessage", title: "Message on the sign-in page", type: "text", rows: 3 }),
    defineField({ name: "requestAccessIntro", title: "Intro on the request-access page", type: "text", rows: 3 }),
    defineField({ name: "welcomeMessage", title: "Welcome message for signed-in dealers", type: "text", rows: 3 }),
    defineField({ name: "supportEmail", type: "string" }),
    defineField({ name: "supportPhone", type: "string" }),
  ],
  preview: { prepare: () => ({ title: "Portal settings" }) },
});

export const brand = defineType({
  name: "brand",
  title: "Brand",
  type: "document",
  fields: [
    defineField({ name: "name", type: "string", validation: (r) => r.required() }),
    defineField({
      name: "storeKey",
      title: "Store key",
      description: "Must match a store in the portal's brand list (src/lib/brands.ts).",
      type: "string",
      options: { list: BRAND_OPTIONS },
      validation: (r) => r.required(),
    }),
    defineField({ name: "active", title: "Show in portal", type: "boolean", initialValue: true }),
    defineField({ name: "logo", type: "image" }),
    defineField({
      name: "footerLogo",
      title: "Logo for dark backgrounds",
      description: "A light/white version shown in the dark footer. Falls back to the built-in file, then to Logo.",
      type: "image",
    }),
    defineField({
      name: "color",
      title: "Brand color",
      description: "Hex color like #e4232a. Used for this brand's tag on product pages and in the inventory.",
      type: "string",
      validation: (r) => r.regex(/^#[0-9a-fA-F]{6}$/).error("Use a 6-digit hex color, e.g. #e4232a"),
    }),
    defineField({
      name: "website",
      title: "Website",
      description: "Linked from the portal footer. Leave blank to use the store's WooCommerce URL.",
      type: "url",
    }),
    defineField({ name: "description", type: "text", rows: 3 }),
    defineField({ name: "sortOrder", type: "number", initialValue: 0 }),
  ],
  orderings: [{ title: "Sort order", name: "sort", by: [{ field: "sortOrder", direction: "asc" }] }],
});

export const announcement = defineType({
  name: "announcement",
  title: "Announcement",
  type: "document",
  fields: [
    defineField({ name: "title", type: "string", validation: (r) => r.required() }),
    defineField({ name: "body", type: "text", rows: 3 }),
    defineField({ name: "active", type: "boolean", initialValue: true }),
    defineField({ name: "startsAt", type: "datetime" }),
    defineField({ name: "endsAt", type: "datetime" }),
  ],
});

/** Page text. Listing annotations replaces Sanity's built-in link, so it's spelled out here. */
const pageText = defineArrayMember({
  type: "block",
  marks: {
    annotations: [
      {
        name: "link",
        title: "Link",
        type: "object",
        fields: [defineField({ name: "href", title: "Link", type: "url", validation: (r) => r.uri({ scheme: ["http", "https", "tel", "mailto"], allowRelative: true }) })],
      },
      {
        name: "textColor",
        title: "Text color",
        type: "object",
        components: { annotation: TextColorAnnotation },
        fields: [defineField({ name: "color", title: "Color", description: "A 6-digit hex color, e.g. #b4532a", type: "string", validation: (r) => r.required().regex(/^#[0-9a-f]{6}$/i, { name: "hex color" }) })],
      },
    ],
  },
});

/** Written with the text editor or with HTML & CSS: the same for pages and blog posts. */
const formatField = defineField({
  name: "format",
  title: "Write the page with",
  type: "string",
  initialValue: "richText",
  options: {
    list: [
      { title: "Text editor", value: "richText" },
      { title: "HTML & CSS", value: "html" },
    ],
    layout: "radio",
    direction: "horizontal",
  },
});
const bodyField = defineField({ name: "body", type: "array", of: [pageText], hidden: ({ parent }) => parent?.format === "html" });
const htmlFields = [
  defineField({
    name: "html",
    title: "HTML",
    description:
      "The page's content. Layout tags, classes, inline styles, images, video and YouTube/Vimeo/Google Maps embeds work. <script> tags and on…= handlers are removed.",
    type: "text",
    rows: 20,
    components: { input: CodeInput },
    hidden: ({ parent }) => parent?.format !== "html",
    validation: (r) => r.max(200_000),
  }),
  defineField({
    name: "css",
    title: "CSS",
    description:
      "Only styles this page, never the portal header or footer. The portal's colors are available as variables, e.g. var(--color-accent), var(--color-ink), var(--color-muted).",
    type: "text",
    rows: 14,
    components: { input: CodeInput },
    hidden: ({ parent }) => parent?.format !== "html",
    validation: (r) => r.max(100_000),
  }),
];

export const page = defineType({
  name: "page",
  title: "Page",
  type: "document",
  // HTML & CSS pages: fields on the left, live preview on the right.
  components: { input: PageFormInput },
  description:
    "Terms, FAQ, shipping policy and other pages dealers can read at /p/<slug>. The footer's policy links use the slugs terms-and-conditions, privacy-policy and return-policy; those three are also public at /legal/<slug>.",
  fields: [
    formatField,
    defineField({ name: "title", type: "string", validation: (r) => r.required() }),
    defineField({ name: "slug", type: "slug", options: { source: "title" }, validation: (r) => r.required() }),
    defineField({ name: "showInNav", title: "Link in the header", type: "boolean", initialValue: false }),
    defineField({ name: "showInFooter", title: "Link in the footer", type: "boolean", initialValue: false }),
    defineField({ name: "description", title: "Search/preview description", type: "string", validation: (r) => r.max(160) }),
    bodyField,
    defineField({
      name: "showTitle",
      title: "Show the page title above the content",
      description: "Turn off if your HTML has its own heading.",
      type: "boolean",
      initialValue: true,
      hidden: ({ parent }) => parent?.format !== "html",
    }),
    ...htmlFields,
  ],
  preview: {
    select: { title: "title", slug: "slug.current", format: "format" },
    prepare: ({ title, slug, format }) => ({ title, subtitle: `/p/${slug ?? ""}${format === "html" ? " · HTML & CSS" : ""}` }),
  },
});

export const post = defineType({
  name: "post",
  title: "Blog post",
  type: "document",
  components: { input: PageFormInput },
  description: "Dealers read these at /blog. A post dated later shows up from then on, once it's published.",
  fields: [
    formatField,
    defineField({ name: "title", type: "string", validation: (r) => r.required() }),
    defineField({ name: "slug", type: "slug", options: { source: "title" }, validation: (r) => r.required() }),
    defineField({ name: "summary", description: "Shown on the Blog page and above the post.", type: "text", rows: 3, validation: (r) => r.max(300) }),
    defineField({ name: "cover", title: "Cover picture", type: "image" }),
    defineField({ name: "publishedAt", title: "Date", description: "Blank uses the day you publish it.", type: "datetime" }),
    defineField({ name: "author", type: "string" }),
    bodyField,
    ...htmlFields,
  ],
  orderings: [{ title: "Newest first", name: "date", by: [{ field: "publishedAt", direction: "desc" }] }],
  preview: {
    select: { title: "title", slug: "slug.current", media: "cover" },
    prepare: ({ title, slug, media }) => ({ title, subtitle: `/blog/${slug ?? ""}`, media }),
  },
});

/**
 * Only content that is fine to be public lives in Sanity: on the free plan a dataset can be
 * read by anyone with the project ID. Prices, discount codes, promotions, brand rules, payment,
 * security and site settings and contact messages are in Postgres, edited in
 * Studio through the portal's own API (src/lib/admin-data, src/sanity/data).
 */
export const schemaTypes = [siteSettings, themeSettings, headerSettings, menuLink, footerSettings, brand, announcement, page, post];
/** One document each, opened directly from the Studio menu. */
export const SINGLETONS = ["siteSettings", "themeSettings", "headerSettings", "footerSettings"];
