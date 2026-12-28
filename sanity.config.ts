"use client";

import { defineConfig } from "sanity";
import { structureTool, type StructureBuilder } from "sanity/structure";
import { visionTool } from "@sanity/vision";
// @sanity/icons v5: each icon is imported from its own path.
import { BlockElementIcon } from "@sanity/icons/BlockElement";
import { CheckmarkCircleIcon } from "@sanity/icons/CheckmarkCircle";
import { ClockIcon } from "@sanity/icons/Clock";
import { CogIcon } from "@sanity/icons/Cog";
import { ColorWheelIcon } from "@sanity/icons/ColorWheel";
import { ControlsIcon } from "@sanity/icons/Controls";
import { CreditCardIcon } from "@sanity/icons/CreditCard";
import { EnvelopeIcon } from "@sanity/icons/Envelope";
import { InboxIcon } from "@sanity/icons/Inbox";
import { LockIcon } from "@sanity/icons/Lock";
import { MenuIcon } from "@sanity/icons/Menu";
import { PackageIcon } from "@sanity/icons/Package";
import { ResetIcon } from "@sanity/icons/Reset";
import { SparklesIcon } from "@sanity/icons/Sparkles";
import { TagIcon } from "@sanity/icons/Tag";
import { UserIcon } from "@sanity/icons/User";
import { UsersIcon } from "@sanity/icons/Users";
import { apiVersion, dataset, projectId } from "./src/sanity/env";
import { schemaTypes, SINGLETONS } from "./src/sanity/schemaTypes";
import { statisticsTool } from "./src/sanity/tools/statistics";
import { QUICK_ACTION_RULES, quickHeaderActions } from "./src/sanity/components/document-actions";
import { DocumentListPane, type DocumentListOptions } from "./src/sanity/components/document-list-pane";
import { ProductsPane } from "./src/sanity/components/products-pane";
import { CachePane } from "./src/sanity/components/cache-pane";
import { TRASH_CHILD, TrashPane } from "./src/sanity/components/trash-pane";

/** A list's own trash, opened from the "Trash" link at the bottom of the list. */
const trashPane = (S: StructureBuilder, kind: string, title: string) =>
  S.component(TrashPane).id(TRASH_CHILD).title(`${title}: trash`).options({ kind, title });
import { DataListPane, DataRecordPane, DataSettingsPane } from "./src/sanity/data/panes";
import { COLLECTIONS, type CollectionKey } from "./src/lib/admin-data/defs";

for (const t of SINGLETONS) QUICK_ACTION_RULES.noActions.add(t);

const singleton = (S: StructureBuilder, type: string, title: string, icon?: React.ComponentType) =>
  S.listItem().title(title).id(type).icon(icon).child(S.document().schemaType(type).documentId(type).title(title));

/**
 * A document list with Duplicate/Delete buttons that appear on the right when you hover
 * a document (src/sanity/components/document-list-pane.tsx). Opens documents in the next
 * pane. Its toolbar has the list's Trash button and, unless `canCreate` is false, "New".
 */
function docList(S: StructureBuilder, id: string, title: string, options: DocumentListOptions, icon?: React.ComponentType, canCreate = true) {
  const pane = S.component(DocumentListPane).id(id).title(title).options({ ...options, canCreate, title });
  return S.listItem()
    .id(id)
    .title(title)
    .icon(icon ?? S.documentTypeListItem(options.type).getIcon())
    .child(
      // The Pages and Blog posts lists open 320px wide, leaving the page editor (and its live preview) more room.
      // It can still be dragged wider.
      (id === "page" || id === "post" ? pane.minWidth(320).currentMaxWidth(320) : pane)
        .child((docId: string) => (docId === TRASH_CHILD ? trashPane(S, options.type, title) : S.document().documentId(docId).schemaType(options.type))),
    );
}

// --- Data kept in Postgres (src/lib/admin-data), not in Sanity's public dataset ---------

/** One record of a Postgres collection, in the pane to the right of its list. */
const recordPane = (S: StructureBuilder, collection: CollectionKey) => (id: string) =>
  S.component(DataRecordPane)
    .id(id)
    .title(COLLECTIONS[collection].singular)
    .options({ collection, id });

/**
 * A list of Postgres records. `id` is part of Studio's URL: /studio/structure/<id>;new opens a
 * blank one (the portal's "New discount code" links use this).
 */
function dataList(S: StructureBuilder, id: string, collection: CollectionKey, icon: React.ComponentType, extra: { title?: string; filter?: string; emptyText?: string } = {}) {
  const title = extra.title ?? COLLECTIONS[collection].title;
  return S.listItem()
    .id(id)
    .title(title)
    .icon(icon)
    .child(
      S.component(DataListPane)
        .id(id)
        .title(title)
        .options({ collection, filter: extra.filter, emptyText: extra.emptyText })
        .child((childId: string) => (childId === TRASH_CHILD ? trashPane(S, collection, COLLECTIONS[collection].title) : recordPane(S, collection)(childId))),
    );
}

const dataSettings = (S: StructureBuilder, collection: CollectionKey, icon: React.ComponentType, id: string = collection) =>
  S.listItem()
    .id(id)
    .title(COLLECTIONS[collection].title)
    .icon(icon)
    .child(S.component(DataSettingsPane).id(collection).title(COLLECTIONS[collection].title).options({ collection }));

const inbox = (S: StructureBuilder, title: string, status: string | null, icon: React.ComponentType) =>
  dataList(S, status ?? "all", "contactMessages", icon, {
    title,
    filter: status ?? undefined,
    emptyText: status === "new" ? "No new messages." : "No messages here.",
  });

export default defineConfig({
  basePath: "/studio",
  title: "Dealer Portal Admin",
  projectId,
  dataset,
  schema: {
    types: schemaTypes,
    // Settings are single documents: hide them from "create new".
    templates: (templates) => templates.filter(({ schemaType }) => !SINGLETONS.includes(schemaType)),
  },
  document: {
    // Delete and Duplicate live in the document header, next to the close button
    // (see quickHeaderActions), so they're removed from the "⋯" menu at the bottom.
    actions: (actions, { schemaType }) => {
      if (SINGLETONS.includes(schemaType)) {
        return actions.filter(({ action }) => action && ["publish", "discardChanges", "restore"].includes(action));
      }
      return actions.filter(({ action }) => action !== "delete" && action !== "duplicate");
    },
    unstable_fieldActions: (prev) => [...prev, ...quickHeaderActions],
  },
  tools: (prev) => [...prev, statisticsTool],
  plugins: [
    structureTool({
      structure: (S) =>
        // One flat menu: each group's items sit directly under a titled divider, instead of
        // opening another column to the right.
        S.list()
          .title("Dealer Portal")
          .items([
            S.divider().title("Inbox"),
            inbox(S, "New messages", "new", EnvelopeIcon),
            inbox(S, "In progress", "in_progress", ClockIcon),
            inbox(S, "Resolved", "resolved", CheckmarkCircleIcon),
            inbox(S, "All messages", null, InboxIcon),

            // Dealer and admin accounts (Postgres users table). Super admins only.
            S.divider().title("Users"),
            dataList(S, "dealers", "dealers", UsersIcon),
            dataList(S, "admins", "admins", UserIcon),

            S.divider().title("Catalog"),
            S.listItem()
              .id("products")
              .title("Products")
              .icon(PackageIcon)
              .child(
                // An existing product's settings open as-is; a product without any opens a
                // blank settings form linked to it.
                S.component(ProductsPane).id("products").title("Products").child(recordPane(S, "productSettings")),
              ),
            docList(S, "brand", "Brands", { type: "brand" }),
            dataList(S, "brandRules", "brandRules", CogIcon),
            dataList(S, "productSettings", "productSettings", ControlsIcon),

            S.divider().title("Promotions & codes"),
            dataList(S, "promotion", "promotions", SparklesIcon),
            dataList(S, "discountCode", "discountCodes", TagIcon),

            S.divider().title("Content"),
            docList(S, "announcement", "Announcements", { type: "announcement" }),
            docList(S, "page", "Pages", { type: "page" }),
            docList(S, "post", "Blog posts", { type: "post" }),

            S.divider().title("Appearance"),
            singleton(S, "themeSettings", "Theme", ColorWheelIcon),
            singleton(S, "headerSettings", "Header", MenuIcon),
            singleton(S, "footerSettings", "Footer", BlockElementIcon),

            S.divider().title("Settings"),
            singleton(S, "siteSettings", "Portal settings"),
            dataSettings(S, "paymentSettings", CreditCardIcon),
            dataSettings(S, "securitySettings", LockIcon),
            // Analytics, cookie banner, maintenance mode. /studio/structure/site (the admin bar links here).
            dataSettings(S, "pluginSettings", CogIcon, "site"),
            S.listItem().id("cache").title("Cache").icon(ResetIcon).child(S.component(CachePane).id("cache").title("Cache")),
          ]),
    }),
    visionTool({ defaultApiVersion: apiVersion }),
  ],
});
