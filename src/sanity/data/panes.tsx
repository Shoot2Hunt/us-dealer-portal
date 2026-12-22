"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, Box, Button, Card, Checkbox, Container, Flex, Grid, Heading, Spinner, Stack, Text, TextInput } from "@sanity/ui";
import { useToast } from "@sanity/ui/toast";
import { usePaneRouter } from "sanity/structure";
import { AddIcon } from "@sanity/icons/Add";
import { CopyIcon } from "@sanity/icons/Copy";
import { EnvelopeIcon } from "@sanity/icons/Envelope";
import { SearchIcon } from "@sanity/icons/Search";
import { TrashIcon } from "@sanity/icons/Trash";
import { cleanValues, defaultValues, getCollection, valueFields, type CollectionDef, type Field, type Values } from "../../lib/admin-data/defs";
import { BRANDS } from "../../lib/brands";
import { TRASH_DAYS } from "../../lib/trash-shared";
import * as api from "./api";
import { FieldInput, FieldStyles } from "./fields";
import { TRASH_CHILD, TrashLink } from "../components/trash-pane";
import { BulkBar, outcome, useSelection } from "../components/bulk-bar";

/**
 * Studio panes for the data kept in Postgres (src/lib/admin-data/defs.ts): a list, one
 * record's form, and a settings form. They look and behave like Studio's own document panes,
 * but read and save through the portal's /api/admin/data, never through Sanity.
 */

type PaneProps = { options?: Record<string, unknown>; childItemId?: string };

const SignIn = ({ message }: { message: string }) => (
  <Card padding={3} radius={2} tone="caution" border>
    <Text size={1}>
      {message}{" "}
      {message.startsWith("Sign in") && (
        <a href="/login?next=/studio" target="_blank" rel="noreferrer">Sign in</a>
      )}
    </Text>
  </Card>
);

function useDef(options?: Record<string, unknown>): CollectionDef | null {
  return getCollection(String(options?.collection ?? ""));
}

// ---------------------------------------------------------------- List

const LIST_STYLES = `
.dp-row a { display: block; color: inherit; text-decoration: none; border-radius: 4px; cursor: pointer; }
.dp-row a:hover [data-ui="Card"] { background: var(--card-muted-bg-color, rgba(127,127,127,.08)); }
.dp-new > a { text-decoration: none; }
`;

/** Options: { collection, filter?, emptyText? }. Opens records in the next pane; "New" opens a blank one. */
export function DataListPane(props: PaneProps) {
  const def = useDef(props.options);
  const filter = typeof props.options?.filter === "string" ? props.options.filter : undefined;
  const emptyText = typeof props.options?.emptyText === "string" ? props.options.emptyText : undefined;
  const { ChildLink } = usePaneRouter();
  const [records, setRecords] = useState<Values[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    if (!def) return;
    const r = await api.listRecords(def.key);
    if (r.ok) {
      setRecords(r.data.records);
      setError(null);
    } else setError(r.error);
  }, [def]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load once, then on every change
    void load();
  }, [load]);
  api.useDataChanged(def?.key ?? "", load);

  const shown = useMemo(() => {
    if (!records || !def) return null;
    const byFilter = filter && def.filters?.[filter] ? records.filter(def.filters[filter]) : records;
    const q = query.trim().toLowerCase();
    if (!q) return byFilter;
    const fields = def.search ?? [];
    return byFilter.filter((r) => fields.some((f) => String(r[f] ?? "").toLowerCase().includes(q)));
  }, [records, def, filter, query]);

  // Bulk actions: tick rows, then turn on/off, mark as…, or move them to the trash.
  const shownIds = useMemo(() => shown?.map((r) => String(r.id)) ?? [], [shown]);
  const selection = useSelection(shownIds);
  const [bulkBusy, setBulkBusy] = useState(false);
  const toast = useToast();
  const bulkable = !!def && (!!def.canDelete || !!def.bulk?.length);

  async function runBulk(action: string, ids: string[]) {
    if (!def || !ids.length) return;
    setBulkBusy(true);
    const r = await api.bulkRecords(def.key, ids, action);
    setBulkBusy(false);
    if (!r.ok) {
      toast.push({ status: "error", title: "Couldn't do that", description: r.error });
      return;
    }
    const { done, failed } = outcome(r.data.results);
    const label = action === "delete" ? "moved to trash" : (def.bulk?.find((a) => a.id === action)?.title.toLowerCase() ?? "updated");
    const noun = (n: number) => `${n} ${n === 1 ? def.singular.toLowerCase() : def.title.toLowerCase()}`;
    if (done) toast.push({ status: "success", title: action === "delete" ? `${noun(done)} moved to trash` : `${label[0]!.toUpperCase()}${label.slice(1)}: ${noun(done)}` });
    if (failed.length) toast.push({ status: "error", title: `${noun(failed.length)} couldn't be changed`, description: failed[0]!.error });
    // Keep only the ones that failed ticked, so they can be tried again.
    selection.setSelected(new Set(failed.map((f) => f.id)));
    api.announceChange(def.key);
    if (action === "delete") api.announceTrashChange();
  }

  if (!def) return <Box padding={4}><Text size={1}>Unknown list.</Text></Box>;

  return (
    <Stack gap={2} padding={2}>
      <style>{LIST_STYLES}</style>
      <Flex gap={2}>
        <Box flex={1}>
          {def.search && <TextInput icon={SearchIcon} fontSize={1} placeholder="Search…" value={query} onChange={(e) => setQuery(e.currentTarget.value)} />}
        </Box>
        {def.canDelete && <TrashLink kind={def.key} selected={props.childItemId === TRASH_CHILD} />}
        {def.canCreate && (
          <div className="dp-new">
            <ChildLink childId="new">
              <Button as="span" icon={AddIcon} text="New" tone="primary" fontSize={1} />
            </ChildLink>
          </div>
        )}
      </Flex>
      {def.description && <Box paddingX={1}><Text size={0} muted>{def.description}</Text></Box>}
      {error && (error.startsWith("Sign in") ? <SignIn message={error} /> : <Card padding={3} tone="critical" radius={2}><Text size={1}>{error}</Text></Card>)}
      {!shown && !error && <Flex justify="center" padding={4}><Spinner muted /></Flex>}
      {shown?.length === 0 && <Box padding={3}><Text size={1} muted>{query ? "Nothing matches." : (emptyText ?? `No ${def.title.toLowerCase()} yet.`)}</Text></Box>}
      {bulkable && (
        <BulkBar
          ids={shownIds}
          selection={selection}
          noun={(n) => (n === 1 ? def.singular.toLowerCase() : def.title.toLowerCase())}
          actions={def.bulk}
          canDelete={!!def.canDelete}
          busy={bulkBusy}
          onAction={runBulk}
        />
      )}
      {shown && shown.length > 0 && (
        <Stack gap={1}>
          {shown.map((r) => {
            const id = String(r.id);
            const view = def.row?.(r) ?? { title: id };
            const selected = props.childItemId === id;
            const ticked = selection.selected.has(id);
            return (
              <Flex className="dp-row" key={id} align="center" gap={2}>
                {bulkable && (
                  <Box paddingLeft={2}>
                    <Checkbox checked={ticked} disabled={bulkBusy} onChange={() => selection.toggle(id)} aria-label={`Select ${view.title}`} />
                  </Box>
                )}
                <Box flex={1} style={{ minWidth: 0 }}>
                  <ChildLink childId={id}>
                    <Card padding={3} radius={2} tone={selected || ticked ? "primary" : "default"} pressed={selected} selected={selected} style={{ opacity: view.muted ? 0.6 : 1 }}>
                      <Stack gap={2}>
                        <Text size={1} weight="semibold" textOverflow="ellipsis">{view.title}</Text>
                        {view.subtitle && <Text size={0} muted textOverflow="ellipsis">{view.subtitle}</Text>}
                      </Stack>
                    </Card>
                  </ChildLink>
                </Box>
              </Flex>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}

// ---------------------------------------------------------------- One record

/** "new-<store>-<productId>-<variationId>": settings for a product that has none yet (Catalog → Products). */
export const newProductSettingsId = (store: string, productId: number, variationId: number) => `new-${store}-${productId}-${variationId}`;
function parseNewProductSettingsId(id: string): Values | null {
  for (const b of BRANDS) {
    const m = id.match(new RegExp(`^new-${b.key}-([0-9]+)-([0-9]+)$`));
    if (m) return { store: b.key, productId: Number(m[1]), variationId: Number(m[2]) };
  }
  return null;
}

/** Options: { collection, id }. id "new" (or a new product's id) opens a blank form. */
export function DataRecordPane(props: PaneProps) {
  const def = useDef(props.options);
  const id = String(props.options?.id ?? "");
  const productStart = def?.key === "productSettings" ? parseNewProductSettingsId(id) : null;
  const isNew = id === "new" || productStart !== null;
  // The record with the id it was loaded for, and which load it came from. Switching records
  // reuses this pane, so the form must only show a record whose id matches, and must redraw on
  // every load (users have no updatedAt to tell one load from the next).
  const [loaded, setLoaded] = useState<{ id: string; n: number; record: Values } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(id);
  // Declared before the load effect below, so it runs first.
  useEffect(() => {
    current.current = id;
  }, [id]);
  const loads = useRef(0);
  const setRecord = useCallback(
    (forId: string, record: Values) => {
      // A slow response for a record the admin has already left: ignore it.
      if (current.current === forId) setLoaded({ id: forId, n: ++loads.current, record });
    },
    [],
  );

  const load = useCallback(async () => {
    if (!def) return;
    setError(null);
    if (isNew) {
      let start: Values = { ...defaultValues(def), ...productStart };
      // A product opened from Catalog → Products: fill in its SKU and name.
      if (productStart) {
        try {
          const res = await fetch(`/api/admin/products?${new URLSearchParams({ store: String(productStart.store), productId: String(productStart.productId), variationId: String(productStart.variationId) })}`, { credentials: "same-origin" });
          const p = res.ok ? ((await res.json()) as { products: { name: string; sku: string | null }[] }).products[0] : undefined;
          if (p) start = { ...start, sku: p.sku, label: p.name };
        } catch {}
      }
      return setRecord(id, start);
    }
    const r = await api.getRecord(def.key, id);
    if (current.current !== id) return;
    if (r.ok) setRecord(id, r.data.record);
    else setError(r.error);
    // productStart is derived from id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def, id, isNew, setRecord]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the record when the pane opens
    void load();
  }, [load]);

  if (!def) return <Box padding={4}><Text size={1}>Unknown list.</Text></Box>;
  if (error) return <Box padding={4}>{error.startsWith("Sign in") ? <SignIn message={error} /> : <Card padding={3} tone="critical" radius={2}><Text size={1}>{error}</Text></Card>}</Box>;
  if (!loaded || loaded.id !== id) return <Flex justify="center" padding={5}><Spinner muted /></Flex>;
  return <RecordEditor key={`${id}:${loaded.n}`} def={def} id={isNew ? null : id} initial={loaded.record} onReload={load} />;
}

/** Options: { collection }. A settings object (payment, security, site settings). */
export function DataSettingsPane(props: PaneProps) {
  const def = useDef(props.options);
  const [record, setRecord] = useState<Values | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!def) return;
    setError(null);
    const r = await api.getSettings(def.key);
    if (r.ok) setRecord(r.data.record);
    else setError(r.error);
  }, [def]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the settings when the pane opens
    void load();
  }, [load]);

  if (!def) return <Box padding={4}><Text size={1}>Unknown settings.</Text></Box>;
  if (error) return <Box padding={4}>{error.startsWith("Sign in") ? <SignIn message={error} /> : <Card padding={3} tone="critical" radius={2}><Text size={1}>{error}</Text></Card>}</Box>;
  if (!record) return <Flex justify="center" padding={5}><Spinner muted /></Flex>;
  return <RecordEditor key={String(record.updatedAt ?? "")} def={def} id={def.key} initial={record} onReload={load} />;
}

// ---------------------------------------------------------------- The form

const onlyValues = (def: CollectionDef, v: Values) => JSON.stringify(valueFields(def).map((f) => v[f.name] ?? null));

/** What a copy starts as: off, with a name/code that doesn't clash. */
function copyOf(def: CollectionDef, v: Values): Values {
  const out: Values = { ...v };
  delete out.id;
  delete out.createdAt;
  delete out.updatedAt;
  if (def.key === "discountCodes") out.code = `${String(v.code ?? "")}-COPY`.slice(0, 30);
  if (def.key === "promotions") Object.assign(out, { title: `${String(v.title ?? "")} (copy)`.slice(0, 80), active: false });
  return out;
}

function RecordEditor({ def, id, initial, onReload }: { def: CollectionDef; id: string | null; initial: Values; onReload: () => void }) {
  const toast = useToast();
  const { replaceCurrent, closeCurrent } = usePaneRouter();
  const [values, setValues] = useState<Values>(initial);
  const [saved, setSaved] = useState<Values>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ message: string; conflict?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const isNew = id === null;
  const dirty = isNew || onlyValues(def, values) !== onlyValues(def, saved);

  const set = (patch: Values) => {
    setValues((v) => ({ ...v, ...patch }));
    // Clear the error on the fields just changed.
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch) && !(k === "product" && ("productId" in patch || "store" in patch)))));
  };

  const save = useCallback(async () => {
    if (busy) return;
    const check = cleanValues(def, values, saved);
    setErrors(check.errors);
    if (Object.keys(check.errors).length) {
      setProblem({ message: "Fix the fields marked in red, then save again." });
      return;
    }
    setBusy(true);
    setProblem(null);
    const base = typeof saved.updatedAt === "string" ? saved.updatedAt : undefined;
    const r =
      def.kind === "singleton"
        ? await api.saveSettings(def.key, values, base)
        : isNew
          ? await api.createRecord(def.key, values)
          : await api.updateRecord(def.key, id, values, base);
    setBusy(false);
    if (!r.ok) {
      setErrors(r.errors ?? {});
      setProblem({ message: r.error, conflict: r.status === 409 });
      return;
    }
    setSaved(r.data.record);
    setValues(r.data.record);
    api.announceChange(def.key);
    toast.push({ status: "success", title: isNew ? `${def.singular} created` : "Saved", description: def.savedNote ?? "Dealers see it on their next page load." });
    if (r.data.warning) toast.push({ status: "warning", title: "One thing didn't work", description: r.data.warning, duration: 10000 });
    if (isNew) replaceCurrent({ id: r.data.id });
  }, [busy, def, values, saved, isNew, id, toast, replaceCurrent]);

  async function remove() {
    // No confirmation: it goes to Studio → Trash, where it can be restored for 30 days.
    if (!id) return;
    setBusy(true);
    const r = await api.deleteRecord(def.key, id);
    setBusy(false);
    if (!r.ok) return setProblem({ message: r.error });
    api.announceChange(def.key);
    api.announceTrashChange();
    toast.push({ status: "success", title: `${def.singular} moved to trash`, description: `Restore it from Trash at the bottom of this list within ${TRASH_DAYS} days.` });
    closeCurrent();
  }

  async function runAction(action: { id: string; title: string }) {
    if (!id) return;
    setBusy(true);
    const r = await api.runAction(def.key, id, action.id);
    setBusy(false);
    if (!r.ok) return toast.push({ status: "error", title: `Couldn't ${action.title.toLowerCase()}`, description: r.error });
    toast.push({ status: "success", title: `${action.title}: done`, description: r.data.message });
  }

  async function duplicate() {
    setBusy(true);
    const r = await api.createRecord(def.key, copyOf(def, values));
    setBusy(false);
    if (!r.ok) return setProblem({ message: `Couldn't duplicate: ${r.error}` });
    api.announceChange(def.key);
    toast.push({ status: "success", title: `${def.singular} duplicated`, description: "Now editing the copy." });
    replaceCurrent({ id: r.data.id });
  }

  // Ctrl/Cmd+S saves; leaving with unsaved changes asks first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty && !isNew) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [save, dirty, isNew]);

  const title = def.kind === "singleton" ? def.title : isNew ? `New ${def.singular.toLowerCase()}` : (def.row?.(values).title ?? def.singular);
  const fixedTitle = def.kind === "keyed" ? def.fixedIds?.find((f) => f.id === id)?.title : undefined;
  const editable = valueFields(def).some((f) => !f.readOnly);

  return (
    <Container width={1} padding={4} sizing="border">
      <FieldStyles />
      <Stack gap={5}>
        <Stack gap={3}>
          <Flex align="center" gap={2}>
            <Box flex={1}>
              <Heading as="h2" size={2} textOverflow="ellipsis">{fixedTitle ? `${fixedTitle}: ${def.singular.toLowerCase()}` : title}</Heading>
            </Box>
            {!isNew && dirty && <Badge tone="caution">Unsaved changes</Badge>}
          </Flex>
          {def.description && def.kind !== "list" && <Text size={1} muted>{def.description}</Text>}
          {typeof saved.updatedAt === "string" && <Text size={0} muted>Last saved {new Date(saved.updatedAt).toLocaleString()}</Text>}
        </Stack>

        {def.sections.map((section, i) => {
          const fields = section.fields.filter((f) => !f.hidden?.(values));
          if (!fields.length) return null;
          return (
            <Stack key={i} gap={4}>
              {(section.title || section.description) && (
                <Stack gap={2}>
                  {section.title && <Text size={1} weight="bold" style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}>{section.title}</Text>}
                  {section.description && <Text size={1} muted>{section.description}</Text>}
                </Stack>
              )}
              <Card padding={4} radius={2} border>
                <Stack gap={5}>{pairUp(fields).map((group) => renderGroup(group, values, errors, set))}</Stack>
              </Card>
            </Stack>
          );
        })}

        {problem && (
          <Card padding={3} radius={2} tone="critical" border>
            <Flex gap={3} align="center">
              <Box flex={1}><Text size={1}>{problem.message}</Text></Box>
              {problem.conflict && <Button type="button" mode="ghost" text="Reload" onClick={onReload} />}
            </Flex>
          </Card>
        )}

        {editable && (
          <Card padding={3} radius={2} shadow={1} style={{ position: "sticky", bottom: 8, zIndex: 1 }}>
            <Flex gap={2} align="center" wrap="wrap">
              <Button type="button" tone="primary" text={busy ? "Saving…" : isNew ? "Create" : "Save"} loading={busy} disabled={busy || !dirty} onClick={() => void save()} />
              <Box flex={1}><Text size={0} muted>{dirty ? "Ctrl+S saves" : "All changes saved"}</Text></Box>
              {!isNew &&
                def.actions?.map((a) => (
                  <Button key={a.id} type="button" mode="ghost" icon={EnvelopeIcon} text={a.title} title={a.description} disabled={busy} onClick={() => void runAction(a)} />
                ))}
              {!isNew && def.canDuplicate && <Button type="button" mode="ghost" icon={CopyIcon} text="Duplicate" disabled={busy} onClick={() => void duplicate()} />}
              {!isNew && def.canDelete && <Button type="button" mode="ghost" tone="critical" icon={TrashIcon} text="Delete" disabled={busy} onClick={() => void remove()} />}
            </Flex>
          </Card>
        )}
        {!editable && !isNew && def.canDelete && (
          <Box>
            <Button type="button" mode="ghost" tone="critical" icon={TrashIcon} text="Delete" disabled={busy} onClick={() => void remove()} />
          </Box>
        )}
      </Stack>
    </Container>
  );
}

/** Half-width fields sit side by side; everything else gets its own row. */
function pairUp(fields: Field[]): Field[][] {
  const out: Field[][] = [];
  for (const f of fields) {
    const last = out[out.length - 1];
    if (f.half && last?.length === 1 && last[0]!.half) last.push(f);
    else out.push([f]);
  }
  return out;
}

function renderGroup(group: Field[], values: Values, errors: Record<string, string>, set: (patch: Values) => void) {
  const field = (f: Field) => (
    <FieldInput key={f.name} field={f} value={values[f.name]} values={values} error={errors[f.name]} onChange={(v) => set({ [f.name]: v })} onPatch={set} />
  );
  return group.length === 1 ? field(group[0]!) : <Grid key={group.map((f) => f.name).join()} gridTemplateColumns={[1, 2]} gap={4}>{group.map(field)}</Grid>;
}
