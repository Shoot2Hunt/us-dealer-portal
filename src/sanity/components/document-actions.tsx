"use client";

import { useCallback } from "react";
import { getDraftId, getPublishedId, useDocumentOperation, useDocumentStore, useEditState, useSchema, type DocumentFieldAction } from "sanity";
import { useToast } from "@sanity/ui/toast";
import { useRouter } from "sanity/router";
import { usePaneRouter } from "sanity/structure";
import { TrashIcon } from "@sanity/icons/Trash";
import { CopyIcon } from "@sanity/icons/Copy";
import { EyeOpenIcon } from "@sanity/icons/EyeOpen";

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
  const docTitle = (draft ?? published)?.title;
  const typeTitle = useSchema().get(type)?.title ?? "Document";
  const documentStore = useDocumentStore();
  const toast = useToast();
  const { navigateIntent } = useRouter();

  const remove = useCallback(() => {
    if (del.disabled) return;
    if (!window.confirm("Delete this document? This removes the draft and the published version, and can't be undone.")) return;
    const name = typeof docTitle === "string" && docTitle.trim() ? `“${docTitle.trim()}”` : `This ${typeTitle.toLowerCase()}`;
    // Report the outcome once Sanity confirms it. Subscribed outside React: the pane (and this
    // hook) closes right after the click, while the toast host lives at the Studio root.
    const sub = documentStore.pair.operationEvents(publishedId, type).subscribe((event) => {
      if (event.op !== "delete") return;
      sub.unsubscribe();
      clearTimeout(giveUp);
      toast.push(
        event.type === "success"
          ? { status: "success", title: `${name} was deleted` }
          : { status: "error", title: `${name} couldn't be deleted`, description: errorText(event.error) },
      );
    });
    const giveUp = setTimeout(() => sub.unsubscribe(), 30_000);
    // Name the draft explicitly: called with no list, Sanity deletes only the published
    // version, which fails while a draft exists (and does nothing for a never-published draft).
    del.execute(hasDraft ? [getDraftId(publishedId)] : []);
    onDeleted?.();
  }, [del, hasDraft, publishedId, type, docTitle, typeTitle, documentStore, toast, onDeleted]);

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
