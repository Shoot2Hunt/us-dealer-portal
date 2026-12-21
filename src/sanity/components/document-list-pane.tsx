"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Box, Button, Card, Checkbox, Flex, Spinner, Stack, Text, TextInput } from "@sanity/ui";
import { useToast } from "@sanity/ui/toast";
import { Preview, useClient, useSchema, type SanityClient } from "sanity";
import { useRouter } from "sanity/router";
import { usePaneRouter } from "sanity/structure";
import { AddIcon } from "@sanity/icons/Add";
import { TrashIcon } from "@sanity/icons/Trash";
import { CopyIcon } from "@sanity/icons/Copy";
import { SearchIcon } from "@sanity/icons/Search";
import { QUICK_ACTION_RULES, useQuickActions } from "./document-actions";
import * as api from "../data/api";
import { useDataChanged } from "../data/api";
import { TRASH_DAYS, type TrashResult } from "../../lib/trash-shared";
import { BulkBar, outcome, useSelection } from "./bulk-bar";
import { TRASH_CHILD, TrashLink } from "./trash-pane";

export type DocumentListOptions = {
  type: string;
  /** Extra GROQ filter, e.g. `coalesce(status, "new") == $status`. */
  filter?: string;
  params?: Record<string, unknown>;
  emptyText?: string;
  /** false: no "New" button (documents of this type are made elsewhere). */
  canCreate?: boolean;
  /** The list's title ("Pages"), for bulk action messages. */
  title?: string;
};

type Row = { id: string; previewId: string; search: string };

const API_VERSION = "2026-11-01";
const publishedId = (id: string) => id.replace(/^drafts\./, "");

/** Hover-to-show actions on the right of each row (and while a row has keyboard focus). */
const STYLES = `
.dp-row-main { position: relative; flex: 1; min-width: 0; }
.dp-row-main > a { display: block; color: inherit; text-decoration: none; border-radius: 4px; cursor: pointer; }
.dp-row button:not(:disabled) { cursor: pointer; }
.dp-row-main .dp-actions { position: absolute; top: 50%; right: 6px; transform: translateY(-50%); display: flex; gap: 2px;
  opacity: 0; pointer-events: none; transition: opacity 120ms ease; border-radius: 4px;
  background: var(--card-bg-color); box-shadow: 0 0 0 1px var(--card-border-color); padding: 2px; }
.dp-row-main:hover .dp-actions, .dp-row-main:focus-within .dp-actions { opacity: 1; pointer-events: auto; }
`;

/**
 * Document list for Studio's menu, like the built-in one but with Duplicate and Delete
 * buttons that appear on the right when you hover a document. Opens documents in the
 * next pane exactly like the built-in list.
 */
export function DocumentListPane(props: { options?: Record<string, unknown>; childItemId?: string }) {
  const { type, filter, params, emptyText, canCreate } = (props.options ?? { type: "" }) as DocumentListOptions;
  const { navigateIntent } = useRouter();
  const client = useClient({ apiVersion: API_VERSION });
  const schemaType = useSchema().get(type);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const paramsKey = JSON.stringify(params ?? {});
  // Reload when Studio says this type changed (e.g. restored from its trash), without waiting
  // for Sanity's live listener.
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((n) => n + 1), []);
  useDataChanged(type, reload);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const groq = `*[_type == $type${filter ? ` && (${filter})` : ""}] | order(_updatedAt desc) [0...1000]{
      _id, "search": lower(array::join([coalesce(title, ""), coalesce(name, ""), coalesce(label, ""), coalesce(code, ""), coalesce(sku, ""), coalesce(email, "")], " "))
    }`;
    const allParams = { ...(JSON.parse(paramsKey) as Record<string, unknown>), type };
    const load = async () => {
      try {
        const docs = await client.fetch<{ _id: string; search: string }[]>(groq, allParams, { perspective: "raw" });
        // One row per document: the draft when there is one (so the preview shows unsaved edits).
        const byId = new Map<string, Row>();
        for (const d of docs) {
          const id = publishedId(d._id);
          if (d._id.startsWith("versions.")) continue;
          const existing = byId.get(id);
          if (!existing || d._id.startsWith("drafts.")) byId.set(id, { id, previewId: d._id, search: d.search ?? existing?.search ?? "" });
        }
        if (!cancelled) {
          setRows([...byId.values()]);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    };
    void load();
    // Live: refetch shortly after any change to documents of this type.
    const sub = client.listen(`*[_type == $type]`, { type }, { visibility: "query", includeResult: false }).subscribe({
      next: () => {
        clearTimeout(timer);
        timer = setTimeout(load, 400);
      },
      error: () => {},
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      sub.unsubscribe();
    };
  }, [client, type, filter, paramsKey, reloads]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q && rows ? rows.filter((r) => r.search.includes(q)) : rows;
  }, [rows, query]);

  // Bulk actions: tick documents, then move them all to the trash.
  const bulkable = !QUICK_ACTION_RULES.noActions.has(type);
  const shownIds = useMemo(() => shown?.map((r) => r.id) ?? [], [shown]);
  const selection = useSelection(shownIds);
  const [bulkBusy, setBulkBusy] = useState(false);
  const toast = useToast();
  const typeTitle = schemaType?.title ?? "Document";
  const listTitle = typeof props.options?.title === "string" ? props.options.title : `${typeTitle}s`;

  async function runBulk(action: string, ids: string[]) {
    if (action !== "delete" || !ids.length) return;
    setBulkBusy(true);
    let results: TrashResult[];
    try {
      results = await trashDocuments(client, type, ids);
    } catch (e) {
      results = ids.map((id) => ({ id, ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    }
    setBulkBusy(false);
    const { done, failed } = outcome(results);
    const noun = (n: number) => `${n} ${(n === 1 ? typeTitle : listTitle).toLowerCase()}`;
    if (done) toast.push({ status: "success", title: `${noun(done)} moved to trash`, description: `Restore them from this list's trash within ${TRASH_DAYS} days.` });
    if (failed.length) toast.push({ status: "error", title: `${noun(failed.length)} couldn't be deleted`, description: failed[0]!.error });
    selection.setSelected(new Set(failed.map((f) => f.id)));
    api.announceTrashChange();
    reload();
  }

  if (!schemaType) return <Box padding={4}><Text size={1}>Unknown document type “{type}”.</Text></Box>;

  return (
    <Stack gap={2} padding={2}>
      <style>{STYLES}</style>
      <Flex gap={2}>
        <Box flex={1}>
          <TextInput icon={SearchIcon} fontSize={1} placeholder="Search…" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
        </Box>
        {!QUICK_ACTION_RULES.noActions.has(type) && <TrashLink kind={type} selected={props.childItemId === TRASH_CHILD} />}
        {canCreate !== false && (
          <Button icon={AddIcon} text="New" tone="primary" fontSize={1} title={`New ${(schemaType.title ?? type).toLowerCase()}`} onClick={() => navigateIntent("create", { type })} />
        )}
      </Flex>
      {error && <Card padding={3} tone="critical" radius={2}><Text size={1}>Couldn&apos;t load documents: {error}</Text></Card>}
      {!shown && !error && <Flex justify="center" padding={4}><Spinner muted /></Flex>}
      {bulkable && (
        <BulkBar
          ids={shownIds}
          selection={selection}
          noun={(n) => (n === 1 ? typeTitle.toLowerCase() : listTitle.toLowerCase())}
          canDelete
          busy={bulkBusy}
          onAction={runBulk}
        />
      )}
      {shown?.length === 0 && (
        <Box padding={3}><Text size={1} muted>{query ? "No documents match." : emptyText ?? "No documents yet."}</Text></Box>
      )}
      {shown && shown.length > 0 && (
        <Stack gap={1}>
          {shown.map((r) => (
            <ListRow
              key={r.id}
              row={r}
              type={type}
              schemaType={schemaType}
              selected={props.childItemId === r.id}
              tick={bulkable ? { checked: selection.selected.has(r.id), disabled: bulkBusy, onToggle: () => selection.toggle(r.id) } : undefined}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

type RowProps = {
  row: Row;
  type: string;
  schemaType: NonNullable<ReturnType<ReturnType<typeof useSchema>["get"]>>;
  selected: boolean;
  /** Bulk actions: the row's checkbox, when the list has them. */
  tick?: { checked: boolean; disabled: boolean; onToggle: () => void };
};

function ListRow({ row, type, schemaType, selected, tick }: RowProps) {
  const { ChildLink } = usePaneRouter();
  const actions = useQuickActions(row.id, type);
  return (
    <Flex className="dp-row" align="center" gap={2}>
      {tick && (
        <Box paddingLeft={2}>
          <Checkbox checked={tick.checked} disabled={tick.disabled} onChange={tick.onToggle} aria-label="Select" />
        </Box>
      )}
      <div className="dp-row-main">
        <ChildLink childId={row.id}>
          <Card padding={1} radius={2} tone={selected || tick?.checked ? "primary" : "default"} pressed={selected} selected={selected} __unstable_focusRing>
            <Preview schemaType={schemaType} value={{ _id: row.previewId, _type: type }} layout="default" />
          </Card>
        </ChildLink>
        {(actions.canDuplicate || actions.canDelete) && (
          <div className="dp-actions">
            {actions.canDuplicate && (
              <Button icon={CopyIcon} mode="bleed" fontSize={1} padding={2} title="Duplicate" aria-label="Duplicate" onClick={actions.copy} />
            )}
            {actions.canDelete && (
              <Button icon={TrashIcon} mode="bleed" tone="critical" fontSize={1} padding={2} title="Delete" aria-label="Delete" onClick={actions.remove} />
            )}
          </div>
        )}
      </div>
    </Flex>
  );
}

/**
 * Bulk delete for Sanity documents. Each one is copied to the trash first and only then deleted
 * (published and draft together); if Sanity refuses (e.g. other content still links to it),
 * the copy is taken back out of the trash. One at a time, so one refusal doesn't stop the rest.
 */
async function trashDocuments(client: SanityClient, type: string, ids: string[]): Promise<TrashResult[]> {
  const all = await client.fetch<Record<string, unknown>[]>(`*[_id in $ids]`, { ids: ids.flatMap((id) => [id, `drafts.${id}`]) }, { perspective: "raw" });
  const byId = new Map(all.map((d) => [String(d._id), d]));
  const results: TrashResult[] = [];
  for (const id of ids) {
    const published = byId.get(id) ?? null;
    const draft = byId.get(`drafts.${id}`) ?? null;
    if (!published && !draft) {
      results.push({ id, ok: true });
      continue;
    }
    const current = draft ?? published!;
    const title = [current.title, current.name, current.label].find((t): t is string => typeof t === "string" && !!t.trim())?.trim() ?? "Untitled";
    const kept = await api.trashSanityDocument({ type, documentId: id, title, snapshot: { published, draft } });
    if (!kept.ok) {
      results.push({ id, ok: false, error: `Couldn't move it to the trash: ${kept.error}` });
      continue;
    }
    try {
      const tx = client.transaction();
      if (draft) tx.delete(`drafts.${id}`);
      if (published) tx.delete(id);
      await tx.commit({ visibility: "sync" });
      results.push({ id, ok: true });
    } catch (e) {
      await api.deleteFromTrash({ ids: [kept.data.id], undo: true });
      results.push({ id, ok: false, error: `“${title}”: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  return results;
}
