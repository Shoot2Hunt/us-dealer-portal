/**
 * Studio → Trash, the parts both the portal and Studio use. Plain data, no server imports.
 * Server side: src/lib/trash.ts. Studio pane: src/sanity/components/trash-pane.tsx.
 */

/** How long deleted items can be restored before they're removed for good. */
export const TRASH_DAYS = 30;

export const trashExpiry = (from = new Date()) => new Date(from.getTime() + TRASH_DAYS * 24 * 60 * 60 * 1000);

/** A Sanity document's two halves as they were when it was deleted (either may be missing). */
export type SanitySnapshot = { published?: Record<string, unknown> | null; draft?: Record<string, unknown> | null };

/** One item in the trash, as Studio sees it. */
export type TrashItemView = {
  id: string;
  source: "data" | "sanity";
  /** Collection key ("discountCodes") or Sanity document type ("page"). */
  kind: string;
  itemId: string;
  title: string;
  deletedAt: string;
  deletedByEmail: string | null;
  expiresAt: string;
  /** Sanity documents only: what Studio puts back on restore. Postgres rows stay on the server. */
  snapshot?: SanitySnapshot;
};

/** Outcome of restoring or deleting one trash item. */
export type TrashResult = { id: string; ok: true } | { id: string; ok: false; error: string };
