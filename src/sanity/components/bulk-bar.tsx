"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Button, Checkbox, Flex, Text } from "@sanity/ui";
import { Menu, MenuButton, MenuItem } from "@sanity/ui/menu";
import { ChevronDownIcon } from "@sanity/icons/ChevronDown";
import { TrashIcon } from "@sanity/icons/Trash";
import { TRASH_DAYS, type TrashResult } from "../../lib/trash-shared";
import { ConfirmDialog } from "./confirm-dialog";

/**
 * Bulk actions for Studio lists: a checkbox on each row (rendered by the list), and this bar
 * with "Select all", the list's own changes (turn on/off, mark as…) and Delete, which moves the
 * selection to the list's trash after an "Are you sure?" dialog.
 */

/** Which rows are ticked. Rows that leave the list (deleted, filtered out) are unticked. */
export function useSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const key = ids.join("\n");
  useEffect(() => {
    const visible = new Set(key ? key.split("\n") : []);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep the selection to rows still shown
    setSelected((s) => (([...s].every((id) => visible.has(id)) ? s : new Set([...s].filter((id) => visible.has(id))))));
  }, [key]);
  const toggle = useCallback(
    (id: string) =>
      setSelected((s) => {
        const next = new Set(s);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const clear = useCallback(() => setSelected(new Set()), []);
  return { selected, setSelected, toggle, clear };
}

export type BulkOutcome = { done: number; failed: Extract<TrashResult, { ok: false }>[] };

/** Summarise a bulk run's per-item results for a toast. */
export function outcome(results: TrashResult[]): BulkOutcome {
  return { done: results.filter((r) => r.ok).length, failed: results.filter((r): r is Extract<TrashResult, { ok: false }> => !r.ok) };
}

export function BulkBar(props: {
  ids: string[];
  selection: ReturnType<typeof useSelection>;
  /** "page" / "pages" for messages. */
  noun: (n: number) => string;
  actions?: { id: string; title: string }[];
  canDelete: boolean;
  busy: boolean;
  /** Runs the action; the delete dialog closes once it resolves. */
  onAction: (action: string, ids: string[]) => Promise<void>;
}) {
  const { ids, selection, noun, actions = [], canDelete, busy, onAction } = props;
  const menuId = useId();
  const [confirming, setConfirming] = useState<string[] | null>(null);
  const chosen = useMemo(() => ids.filter((id) => selection.selected.has(id)), [ids, selection.selected]);
  const all = ids.length > 0 && chosen.length === ids.length;


  if (!ids.length || (!canDelete && !actions.length)) return null;

  return (
    <Flex align="center" gap={2} paddingX={1} wrap="wrap" style={{ minHeight: 33 }}>
      <Flex as="label" align="center" gap={2} paddingX={2} style={{ cursor: busy ? "default" : "pointer" }}>
        <Checkbox
          checked={all}
          indeterminate={chosen.length > 0 && !all}
          disabled={busy}
          onChange={() => selection.setSelected(all ? new Set() : new Set(ids))}
          aria-label={all ? "Unselect all" : "Select all"}
        />
        <Text size={1} muted={!chosen.length}>{chosen.length ? `${chosen.length} selected` : "Select all"}</Text>
      </Flex>
      {chosen.length > 0 && (
        <>
          {actions.length > 0 && (
            <MenuButton
              id={`bulk-${menuId}`}
              button={<Button text="Actions" iconRight={ChevronDownIcon} mode="ghost" fontSize={1} padding={2} disabled={busy} loading={busy && !confirming} />}
              menu={
                <Menu>
                  {actions.map((a) => (
                    <MenuItem key={a.id} text={a.title} fontSize={1} onClick={() => void onAction(a.id, chosen)} />
                  ))}
                </Menu>
              }
              popover={{ portal: true, placement: "bottom-start" }}
            />
          )}
          {canDelete && (
            <Button icon={TrashIcon} text="Delete" mode="ghost" tone="critical" fontSize={1} padding={2} disabled={busy} onClick={() => setConfirming(chosen)} />
          )}
          <Button text="Clear" mode="bleed" fontSize={1} padding={2} disabled={busy} onClick={selection.clear} />
        </>
      )}

      {confirming && (
        <ConfirmDialog
          title={`Move ${confirming.length} ${noun(confirming.length)} to the trash?`}
          confirmText="Yes, move to trash"
          icon={TrashIcon}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => void onAction("delete", confirming).then(() => setConfirming(null))}
        >
          <Text size={1} weight="semibold">Are you sure?</Text>
          <Text size={1}>
            {confirming.length === 1 ? "It" : "They"} can be restored from this list&apos;s trash for {TRASH_DAYS} days, then {confirming.length === 1 ? "it's" : "they're"} deleted for good.
          </Text>
        </ConfirmDialog>
      )}
    </Flex>
  );
}
