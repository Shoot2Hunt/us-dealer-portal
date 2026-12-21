"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Box, Button, Card, Checkbox, Flex, Heading, Spinner, Stack, Text, TextInput } from "@sanity/ui";
import { useToast } from "@sanity/ui/toast";
import { useClient, useSchema } from "sanity";
import { usePaneRouter } from "sanity/structure";
import { RestoreIcon } from "@sanity/icons/Restore";
import { SearchIcon } from "@sanity/icons/Search";
import { TrashIcon } from "@sanity/icons/Trash";
import { getCollection } from "../../lib/admin-data/defs";
import { TRASH_DAYS, type TrashItemView, type TrashResult } from "../../lib/trash-shared";
import * as api from "../data/api";
import { apiVersion } from "../env";
import { ConfirmDialog } from "./confirm-dialog";

/**
 * A Studio list's trash: the "Trash" link at the bottom of each list (TrashLink) opens it. Deleted items wait here for 30 days (src/lib/trash.ts):
 * restore one, several or all of it, delete some for good, or empty the whole trash.
 */

const DAY = 24 * 60 * 60 * 1000;
const daysLeft = (expiresAt: string) => Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / DAY));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Sanity sets these itself when a document is created. */
function forCreate(doc: Record<string, unknown>) {
  const out = { ...doc };
  delete out._rev;
  delete out._updatedAt;
  return out as { _id: string; _type: string } & Record<string, unknown>;
}

type Confirm = { kind: "empty" } | { kind: "delete"; ids: string[] };

/** The child id that opens a list's trash next to it (sanity.config.ts routes it to TrashPane). */
export const TRASH_CHILD = "trash";

/**
 * "Trash · 3" at the bottom of a Studio list: opens that list's deleted items in the next pane.
 * The count follows deletes, restores and empties made anywhere in this Studio tab.
 */
export function TrashLink({ kind, selected }: { kind: string; selected: boolean }) {
  const { ChildLink } = usePaneRouter();
  const [count, setCount] = useState<number | null>(null);
  const load = useCallback(async () => {
    const r = await api.trashCount(kind);
    setCount(r.ok ? r.data.count : null);
  }, [kind]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load once, then on every change
    void load();
  }, [load]);
  api.useDataChanged(api.TRASH, load);

  return (
    <div className="dp-trash-link">
      {/* Stays at the bottom of the pane, however long the list. */}
      <style>{`.dp-trash-link { position: sticky; bottom: 0; z-index: 1; margin-top: auto; }
.dp-trash-link > a { display: block; color: inherit; text-decoration: none; border-radius: 4px; }`}</style>
      <ChildLink childId={TRASH_CHILD}>
        <Card padding={3} radius={2} tone={selected ? "primary" : "default"} pressed={selected} selected={selected} style={{ borderTop: "1px solid var(--card-border-color)" }}>
          <Flex align="center" gap={3}>
            <Text size={1} muted><TrashIcon /></Text>
            <Box flex={1}><Text size={1} muted>Trash</Text></Box>
            {!!count && <Badge fontSize={0}>{count}</Badge>}
          </Flex>
        </Card>
      </ChildLink>
    </div>
  );
}

export function TrashPane(props: { options?: Record<string, unknown> }) {
  // One list's trash (a Sanity type or collection key), or everything when there's none.
  const kind = typeof props.options?.kind === "string" ? props.options.kind : undefined;
  /** "Pages", "Promotions": the list this trash belongs to. */
  const listTitle = kind && typeof props.options?.title === "string" ? props.options.title : undefined;
  const toast = useToast();
  const schema = useSchema();
  const client = useClient({ apiVersion });
  const [items, setItems] = useState<TrashItemView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const load = useCallback(async () => {
    const r = await api.listTrash(kind);
    if (!r.ok) return setError(r.error);
    setError(null);
    setItems(r.data.items);
    // Forget selections and errors for items that are gone.
    const ids = new Set(r.data.items.map((i) => i.id));
    setSelected((s) => new Set([...s].filter((id) => ids.has(id))));
    setFailures((f) => Object.fromEntries(Object.entries(f).filter(([id]) => ids.has(id))));
  }, [kind]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load once, then on every change
    void load();
  }, [load]);
  api.useDataChanged(api.TRASH, load);

  const kindTitle = useCallback(
    (item: TrashItemView) => (item.source === "sanity" ? (schema.get(item.kind)?.title ?? item.kind) : (getCollection(item.kind)?.singular ?? item.kind)),
    [schema],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!items || !q) return items;
    return items.filter((i) => `${i.title} ${kindTitle(i)} ${i.deletedByEmail ?? ""}`.toLowerCase().includes(q));
  }, [items, query, kindTitle]);

  const shownIds = shown?.map((i) => i.id) ?? [];
  const chosen = shownIds.filter((id) => selected.has(id));
  const allChosen = shownIds.length > 0 && chosen.length === shownIds.length;

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(shownIds));

  /**
   * Sanity documents go back into Sanity first, from here, with the admin's own Sanity login
   * (createIfNotExists, so trying again after a half-finished restore is safe). Then the
   * portal restores its own records and takes everything that made it back out of the trash.
   */
  async function restore(ids: string[]) {
    if (!items || !ids.length || busy) return;
    setBusy(true);
    const byId = new Map(items.map((i) => [i.id, i]));
    const results: TrashResult[] = [];
    const ready: string[] = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (!item) continue;
      if (item.source === "data") {
        ready.push(id);
        continue;
      }
      const docs = [item.snapshot?.published, item.snapshot?.draft].filter((d): d is Record<string, unknown> => !!d);
      try {
        const tx = client.transaction();
        for (const d of docs) tx.createIfNotExists(forCreate(d));
        await tx.commit({ visibility: "sync" });
        ready.push(id);
      } catch (e) {
        results.push({ id, ok: false, error: `Sanity refused it: ${e instanceof Error ? e.message : String(e)}` });
      }
    }
    if (ready.length) {
      const r = await api.restoreTrash(ready);
      if (r.ok) results.push(...r.data.results);
      else results.push(...ready.map((id) => ({ id, ok: false as const, error: r.error })));
    }
    setBusy(false);

    const done = results.filter((r) => r.ok);
    const failed = results.filter((r): r is Extract<TrashResult, { ok: false }> => !r.ok);
    setFailures((f) => {
      const next = { ...f };
      for (const r of done) delete next[r.id];
      for (const r of failed) next[r.id] = r.error;
      return next;
    });
    setSelected(new Set(failed.map((r) => r.id)));
    // Every open list that got something back reloads now, Sanity lists included: their live
    // listener can lag behind, which left restored documents missing until a page refresh.
    for (const k of new Set(done.map((r) => byId.get(r.id)).filter((i) => !!i).map((i) => i!.kind))) api.announceChange(k);
    if (done.length) {
      const one = done.length === 1 ? byId.get(done[0]!.id) : undefined;
      toast.push({ status: "success", title: one ? `“${one.title}” restored` : `${plural(done.length, "item")} restored` });
    }
    if (failed.length) {
      toast.push({ status: "error", title: `${plural(failed.length, "item")} couldn't be restored`, description: failed.length === 1 ? failed[0]!.error : "The reasons are shown on each one." });
    }
    // Reloads this pane and the Trash links' counts.
    api.announceTrashChange();
  }

  async function deleteForGood(which: Confirm) {
    setBusy(true);
    const r = await api.deleteFromTrash(which.kind === "empty" ? { all: true, kind } : { ids: which.ids });
    setBusy(false);
    setConfirm(null);
    if (!r.ok) {
      toast.push({ status: "error", title: which.kind === "empty" ? "Couldn't empty the trash" : "Couldn't delete these", description: r.error });
      return;
    }
    toast.push({ status: "success", title: which.kind === "empty" ? "Trash emptied" : `${plural(r.data.deleted, "item")} deleted for good` });
    if (which.kind === "empty") setSelected(new Set());
    // Reloads this pane and the Trash links' counts.
    api.announceTrashChange();
  }

  const total = items?.length ?? 0;

  return (
    <Box padding={4}>
      <Stack gap={4}>
        <Stack gap={3}>
          <Heading as="h2" size={2}>{listTitle ? `${listTitle}: trash` : "Trash"}</Heading>
          <Text size={1} muted>
            {listTitle ? `Deleted ${listTitle.toLowerCase()} stay` : "Anything deleted in Studio stays"} here for {TRASH_DAYS} days, then it&apos;s removed for good. Restore puts it back exactly as it was.
          </Text>
        </Stack>

        {error && (
          <Card padding={3} radius={2} tone={error.startsWith("Sign in") ? "caution" : "critical"} border>
            <Text size={1}>
              {error}{" "}
              {error.startsWith("Sign in") && <a href="/login?next=/studio" target="_blank" rel="noreferrer">Sign in</a>}
            </Text>
          </Card>
        )}
        {!items && !error && <Flex justify="center" padding={4}><Spinner muted /></Flex>}

        {items && total === 0 && (
          <Card padding={5} radius={2} border>
            <Stack gap={3}>
              <Text align="center" size={1} weight="semibold">The trash is empty</Text>
              <Text align="center" size={1} muted>Deleted items show up here for {TRASH_DAYS} days.</Text>
            </Stack>
          </Card>
        )}

        {items && total > 0 && (
          <>
            <Card padding={2} radius={2} shadow={1} style={{ position: "sticky", top: 0, zIndex: 1 }}>
              <Flex gap={2} align="center" wrap="wrap">
                <Flex as="label" align="center" gap={2} paddingX={2} style={{ cursor: "pointer" }}>
                  <Checkbox checked={allChosen} indeterminate={chosen.length > 0 && !allChosen} onChange={toggleAll} disabled={busy || !shownIds.length} />
                  <Text size={1}>{chosen.length ? `${chosen.length} selected` : "Select all"}</Text>
                </Flex>
                <Button icon={RestoreIcon} text={chosen.length ? `Restore ${chosen.length}` : "Restore"} tone="primary" fontSize={1} padding={2} disabled={busy || !chosen.length} loading={busy && !confirm} onClick={() => void restore(chosen)} />
                <Button icon={TrashIcon} text="Delete forever" mode="ghost" tone="critical" fontSize={1} padding={2} disabled={busy || !chosen.length} onClick={() => setConfirm({ kind: "delete", ids: chosen })} />
                <Box flex={1} />
                <Button icon={TrashIcon} text="Empty trash" tone="critical" fontSize={1} padding={2} disabled={busy} onClick={() => setConfirm({ kind: "empty" })} />
              </Flex>
            </Card>

            <TextInput icon={SearchIcon} fontSize={1} placeholder="Search the trash…" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />

            {shown?.length === 0 && <Box padding={3}><Text size={1} muted>Nothing in the trash matches.</Text></Box>}
            <Stack gap={2}>
              {shown?.map((item) => {
                const left = daysLeft(item.expiresAt);
                const isOn = selected.has(item.id);
                return (
                  <Card key={item.id} padding={3} radius={2} border tone={failures[item.id] ? "critical" : isOn ? "primary" : "default"}>
                    <Stack gap={3}>
                      <Flex gap={3} align="center">
                        <Checkbox checked={isOn} onChange={() => toggle(item.id)} disabled={busy} aria-label={`Select ${item.title}`} />
                        <Stack gap={2} flex={1} style={{ minWidth: 0 }} onClick={() => !busy && toggle(item.id)}>
                          <Text size={1} weight="semibold" textOverflow="ellipsis">{item.title}</Text>
                          <Text size={0} muted textOverflow="ellipsis">
                            {kind ? "Deleted" : `${kindTitle(item)} · deleted`} {new Date(item.deletedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                            {item.deletedByEmail ? ` by ${item.deletedByEmail}` : ""}
                          </Text>
                        </Stack>
                        <Badge tone={left <= 3 ? "critical" : left <= 7 ? "caution" : "default"} fontSize={0} title={`Removed for good on ${new Date(item.expiresAt).toLocaleDateString()}`}>
                          {left <= 0 ? "Today" : `${plural(left, "day")} left`}
                        </Badge>
                        <Button icon={RestoreIcon} mode="bleed" fontSize={1} padding={2} title="Restore" aria-label={`Restore ${item.title}`} disabled={busy} onClick={() => void restore([item.id])} />
                      </Flex>
                      {failures[item.id] && <Text size={1}>{failures[item.id]}</Text>}
                    </Stack>
                  </Card>
                );
              })}
            </Stack>
          </>
        )}
      </Stack>

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "empty" ? listTitle ? `Empty the ${listTitle.toLowerCase()} trash?` : "Empty the trash?" : `Delete ${plural(confirm.ids.length, "item")} forever?`}
          confirmText={confirm.kind === "empty" ? "Yes, empty trash" : "Yes, delete forever"}
          icon={TrashIcon}
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void deleteForGood(confirm)}
        >
          <Text size={1} weight="semibold">Are you sure?</Text>
          <Text size={1}>
            {confirm.kind === "empty"
              ? `This permanently deletes all ${plural(total, "item")} in the ${listTitle ? `${listTitle.toLowerCase()} ` : ""}trash.`
              : `This permanently deletes the ${plural(confirm.ids.length, "selected item")}.`}{" "}
            {confirm.kind === "empty" || confirm.ids.length > 1 ? "They" : "It"} can&apos;t be restored afterwards.
          </Text>
        </ConfirmDialog>
      )}
    </Box>
  );
}
