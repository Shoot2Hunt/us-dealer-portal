"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useConfirm } from "@/components/confirm-dialog";
import { showToast } from "@/components/toaster";
import type { TrashResult } from "@/lib/trash-shared";
import { api, json } from "../_ui/api";
import { Pager, rowActions, ViewLinks } from "../_ui/list-parts";
import { LocalDate } from "../_ui/local-date";

export type TrashRow = { id: string; title: string; kind: string; deletedAt: string; deletedBy: string | null; expiresAt: string };
type List = { rows: TrashRow[]; page: number; pages: number; total: number };

const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

export function TrashList({ kind, list, counts }: { kind: string; list: List; counts: { id: string; title: string; n: number }[] }) {
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [action, setAction] = useState("");
  const [failed, setFailed] = useState<Record<string, string>>({});
  const { rows } = list;
  const chosen = rows.filter((r) => picked.has(r.id));
  const allOn = rows.length > 0 && chosen.length === rows.length;

  async function restore(targets: TrashRow[]) {
    setBusy(true);
    const r = await api<{ results: TrashResult[] }>("/api/admin/trash/restore", json("POST", { ids: targets.map((t) => t.id), recreate: true }));
    setBusy(false);
    if (!r.ok) return showToast(r.error, { ok: false });
    const errors = r.data.results.flatMap((x) => (x.ok ? [] : [[x.id, x.error] as const]));
    const done = targets.length - errors.length;
    setFailed(Object.fromEntries(errors));
    setPicked(new Set());
    if (done) showToast(targets.length === 1 ? `Restored “${targets[0]!.title}”.` : `Restored ${items(done)}.`);
    if (errors.length) showToast(errors.length === 1 ? errors[0]![1] : `${items(errors.length)} couldn't be restored. The reasons are in the list.`, { ok: false });
    router.refresh();
  }

  async function destroy(which: TrashRow[] | "all") {
    const n = which === "all" ? list.total : which.length;
    const ok = await confirm({
      title: which === "all" ? "Empty the trash?" : n === 1 ? `Delete “${which[0]!.title}” permanently?` : `Delete ${items(n)} permanently?`,
      body: `${which === "all" ? `This deletes ${items(n)} for good. ` : ""}This can't be undone.`,
      confirmLabel: which === "all" ? "Empty Trash" : "Delete permanently",
      tone: "danger",
      icon: "icon-[lucide--trash-2]",
    });
    if (!ok) return;
    setBusy(true);
    const r = await api<{ deleted: number }>("/api/admin/trash", json("DELETE", which === "all" ? { all: true, ...(kind ? { kind } : {}) } : { ids: which.map((t) => t.id) }));
    setBusy(false);
    if (r.ok) setPicked(new Set());
    showToast(r.ok ? `Deleted ${items(r.data.deleted)} permanently.` : r.error, { ok: r.ok });
    router.refresh();
  }

  const apply = () => (action === "restore" ? restore(chosen) : action === "delete" ? destroy(chosen) : undefined);
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="space-y-3">
      {confirmDialog}
      <ViewLinks base="/admin/trash" param="kind" counts={counts} current={kind} label="Filter trash" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <select aria-label="Bulk actions" className="input w-auto py-1.5" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">Bulk actions</option>
            <option value="restore">Restore</option>
            <option value="delete">Delete permanently</option>
          </select>
          <button type="button" className="btn-ghost" disabled={busy || !action || !chosen.length} onClick={apply}>Apply</button>
          <button type="button" className="btn-ghost text-red-700" disabled={busy || !list.total} onClick={() => destroy("all")}>Empty Trash</button>
          {chosen.length > 0 && <span className="self-center text-sm text-muted">{chosen.length} selected</span>}
        </div>
        <Pager base="/admin/trash" filters={{ kind }} page={list.page} pages={list.pages} total={list.total} />
      </div>
      <div className="overflow-x-auto rounded border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left">
            <tr>
              <th className="w-10 px-3 py-2.5"><input type="checkbox" aria-label="Select all on this page" checked={allOn} disabled={!rows.length} onChange={() => setPicked(allOn ? new Set() : new Set(rows.map((r) => r.id)))} /></th>
              <th className="px-3 py-2.5 font-medium">Item</th>
              <th className="px-3 py-2.5 font-medium">Type</th>
              <th className="px-3 py-2.5 font-medium max-md:hidden">Deleted</th>
              <th className="px-3 py-2.5 font-medium max-md:hidden">Removed for good</th>
            </tr>
          </thead>
          <tbody>
            {!rows.length && <tr><td colSpan={5} className="px-3 py-10 text-center text-muted">The trash is empty.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className="group border-t border-line align-top first:border-t-0 hover:bg-panel/60">
                <td className="px-3 py-3"><input type="checkbox" aria-label={`Select ${r.title}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></td>
                <td className="min-w-52 px-3 py-3">
                  <span className="font-semibold">{r.title}</span>
                  <div className={rowActions}>
                    <span><button type="button" disabled={busy} className="text-accent hover:underline" onClick={() => restore([r])}>Restore</button></span>
                    <span><button type="button" disabled={busy} className="text-red-700 hover:underline" onClick={() => destroy([r])}>Delete permanently</button></span>
                  </div>
                  {failed[r.id] && <p className="mt-1 text-red-800">{failed[r.id]}</p>}
                </td>
                <td className="px-3 py-3">{r.kind}</td>
                <td className="px-3 py-3 max-md:hidden"><LocalDate iso={r.deletedAt} time />{r.deletedBy && <span className="block text-xs text-muted">by {r.deletedBy}</span>}</td>
                <td className="px-3 py-3 max-md:hidden"><LocalDate iso={r.expiresAt} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
