"use client";

import { useCallback, useRef } from "react";
import { getDraftId, getPublishedId, useClient, useDocumentOperation, useDocumentStore, useEditState, useSchema, type DocumentFieldAction } from "sanity";
import { useToast } from "@sanity/ui/toast";
import { useRouter } from "sanity/router";
import { usePaneRouter } from "sanity/structure";
import { TrashIcon } from "@sanity/icons/Trash";
import { CopyIcon } from "@sanity/icons/Copy";
import { EyeOpenIcon } from "@sanity/icons/EyeOpen";
import { TRASH_DAYS, type SanitySnapshot } from "../../lib/trash-shared";
import * as api from "../data/api";
import { apiVersion } from "../env";

/** Studio menus: set by sanity.config.ts so this file has no schema import cycle. */
export const QUICK_ACTION_RULES = {
  /** Single settings documents: never deleted or duplicated. */
  noActions: new Set<string>(),
  /** Created by the portal (e.g. contact messages): can be deleted but not duplicated. */
  noDuplicate: new Set<string>(),
};

const errorText = (e: unknown) => (e instanceof Error ? e.message : typeof e === "string" ? e : undefined);

const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

/**
 * Delete and duplicate for one document, shared by the header buttons and the list rows.
 * Delete removes both the draft and the published version, after a confirmation.
 */
export function useQuickActions(documentId: string, type: string, onDeleted?: () => void) {
  const publishedId = getPublishedId(documentId);
  const { delete: del, duplicate } = useDocumentOperation(publishedId, type);
  const { draft, published } = useEditState(publishedId, type);
  const hasDraft = !!draft;
  const current = draft ?? published;
  // Brands are named by `name`, most other documents by `title`.
  const docTitle = current?.title ?? current?.name ?? current?.label;
  const typeTitle = useSchema().get(type)?.title ?? "Document";
  const documentStore = useDocumentStore();
  const client = useClient({ apiVersion });
  const removing = useRef(false);
  const toast = useToast();
  const { navigateIntent } = useRouter();

  const remove = useCallback(async () => {
    if (del.disabled || removing.current) return;
    removing.current = true;
    try {
      const plain = typeof docTitle === "string" && docTitle.trim() ? docTitle.trim() : "";
      const name = plain ? `“${plain}”` : `This ${typeTitle.toLowerCase()}`;
      const draftId = getDraftId(publishedId);

      // No confirmation: a copy goes to Studio → Trash first (src/lib/trash.ts), and the
      // document is only deleted once that copy is safely kept.
      let snapshot: SanitySnapshot;
      try {
        const docs = await client.fetch<Record<string, unknown>[]>(`*[_id in $ids]`, { ids: [publishedId, draftId] }, { perspective: "raw" });
        snapshot = { published: docs.find((d) => d._id === publishedId) ?? null, draft: docs.find((d) => d._id === draftId) ?? null };
      } catch (e) {
        toast.push({ status: "error", title: `${name} couldn't be deleted`, description: errorText(e) });
        return;
      }
      if (!snapshot.published && !snapshot.draft) return;
      const kept = await api.trashSanityDocument({ type, documentId: publishedId, title: plain || `Untitled ${typeTitle.toLowerCase()}`, snapshot });
      if (!kept.ok) {
        toast.push({ status: "error", title: `${name} wasn't deleted`, description: `Couldn't move it to the trash: ${kept.error}` });
        return;
      }

      // Report the outcome once Sanity confirms it. Subscribed outside React: the pane (and this
      // hook) closes right after the click, while the toast host lives at the Studio root.
      const sub = documentStore.pair.operationEvents(publishedId, type).subscribe((event) => {
        if (event.op !== "delete") return;
        sub.unsubscribe();
        clearTimeout(giveUp);
        if (event.type === "success") {
          api.announceTrashChange();
          toast.push({ status: "success", title: `${name} moved to trash`, description: `Restore it from Trash at the bottom of this list within ${TRASH_DAYS} days.` });
        } else {
          // Still in Sanity: take back the copy so the trash doesn't list it.
          void api.deleteFromTrash({ ids: [kept.data.id], undo: true });
          toast.push({ status: "error", title: `${name} couldn't be deleted`, description: errorText(event.error) });
        }
      });
      const giveUp = setTimeout(() => sub.unsubscribe(), 30_000);
      // Name the draft explicitly: called with no list, Sanity deletes only the published
      // version, which fails while a draft exists (and does nothing for a never-published draft).
      del.execute(hasDraft ? [draftId] : []);
      onDeleted?.();
    } finally {
      removing.current = false;
    }
  }, [del, hasDraft, publishedId, type, docTitle, typeTitle, documentStore, toast, onDeleted, client]);

  const copy = useCallback(() => {
    if (duplicate.disabled) return;
    const id = newId();
    duplicate.execute(id);
    navigateIntent("edit", { id, type });
  }, [duplicate, navigateIntent, type]);

  return {
    remove,
    copy,
    canDelete: !del.disabled && !QUICK_ACTION_RULES.noActions.has(type),
    canDuplicate: !duplicate.disabled && !QUICK_ACTION_RULES.noActions.has(type) && !QUICK_ACTION_RULES.noDuplicate.has(type),
  };
}

/**
 * Header buttons next to the document's close button. Registered as document-level
 * "field actions" with renderAsButton, which Studio draws in the document header.
 * Hidden on individual fields (only the document root, path []).
 */
function headerAction(kind: "delete" | "duplicate"): DocumentFieldAction {
  return {
    name: `quick-${kind}`,
    useAction(props) {
      const pane = usePaneRouter();
      const actions = useQuickActions(props.documentId, props.documentType, pane.closeCurrent);
      const atRoot = props.path.length === 0;
      if (kind === "delete") {
        return {
          type: "action",
          title: "Delete",
          icon: TrashIcon,
          tone: "critical",
          renderAsButton: true,
          hidden: !atRoot || QUICK_ACTION_RULES.noActions.has(props.documentType),
          disabled: !actions.canDelete,
          onAction: actions.remove,
        };
      }
      return {
        type: "action",
        title: "Duplicate",
        icon: CopyIcon,
        renderAsButton: true,
        hidden: !atRoot || QUICK_ACTION_RULES.noActions.has(props.documentType) || QUICK_ACTION_RULES.noDuplicate.has(props.documentType),
        disabled: !actions.canDuplicate,
        onAction: actions.copy,
      };
    },
  };
}

/** Document types with a Preview button, and where their preview lives in the portal. */
const PREVIEW_PATHS: Record<string, (id: string) => string> = {
  page: (id) => `/preview/page/${encodeURIComponent(id)}`,
  post: (id) => `/preview/post/${encodeURIComponent(id)}`,
};

/**
 * Preview: opens the document in the portal in a new tab, unpublished edits included
 * (src/app/(site)/(portal)/preview). Studio saves drafts as you type, so it's never stale for long.
 */
const previewAction: DocumentFieldAction = {
  name: "quick-preview",
  useAction(props) {
    const path = PREVIEW_PATHS[props.documentType];
    const { draft, published } = useEditState(getPublishedId(props.documentId), props.documentType);
    const exists = !!(draft ?? published);
    return {
      type: "action",
      title: exists ? "Preview" : "Preview (type something first)",
      icon: EyeOpenIcon,
      renderAsButton: true,
      hidden: !path || props.path.length !== 0,
      disabled: !exists,
      onAction: () => {
        if (path) window.open(path(getPublishedId(props.documentId)), "_blank", "noopener");
      },
    };
  },
};

export const quickHeaderActions: DocumentFieldAction[] = [previewAction, headerAction("duplicate"), headerAction("delete")];
