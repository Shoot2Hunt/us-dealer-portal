import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, ne, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { revalidateTag } from "next/cache";
import { brandRules, contactMessages, db, discountCodes, portalSettings, productSettings, promotions, trashItems, type User } from "@/lib/db";
import { audit } from "@/lib/audit";
import { can } from "@/lib/auth/roles";
import { PORTAL_DATA_TAG } from "@/lib/portal-data";
import { trashExpiry, type TrashResult } from "@/lib/trash-shared";
import { cleanValues, defaultValues, getCollection, maskSecrets, valueFields, type CollectionDef, type Values } from "./defs";
import { deleteContent, getContent, getContentSettings, listContent, saveContent } from "./content-records";
import type { SaveMode } from "./save-mode";
import { createUser, getUser, isUserCollection, listUsers, sendWelcome, updateUser } from "./users";

/**
 * Reads and writes for the Studio data panes (/api/admin/data). Every save is checked with
 * the collection's definition (defs.ts), recorded in the audit log, and clears the portal's
 * cache so dealers see it on their next page load.
 */

type Table = { table: PgTable; order: (c: Record<string, PgColumn>) => SQL[]; limit?: number };

const TABLES: Record<string, Table> = {
  discountCodes: { table: discountCodes, order: (c) => [desc(c.updatedAt!)] },
  promotions: { table: promotions, order: (c) => [asc(c.sortOrder!), desc(c.createdAt!)] },
  productSettings: { table: productSettings, order: (c) => [desc(c.updatedAt!)] },
  brandRules: { table: brandRules, order: (c) => [asc(c.id!)] },
  contactMessages: { table: contactMessages, order: (c) => [desc(c.submittedAt!)], limit: 2000 },
};

export type SaveResult =
  /** `warning`: it saved, but something that goes with it didn't (e.g. an email failed). */
  | { ok: true; id: string; record: Values; warning?: string }
  | { ok: false; status: 400 | 404 | 409; error: string; errors?: Record<string, string> };

const cols = (t: PgTable) => getTableColumns(t) as unknown as Record<string, PgColumn>;

/** Database row → JSON for Studio: dates as ISO strings. */
function toJson(row: Record<string, unknown>): Values {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));
}

/** Cleaned values → database row: ISO strings to dates for datetime fields. */
function toRow(def: CollectionDef, values: Values): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const f of valueFields(def)) {
    const v = values[f.name];
    row[f.name] = f.type === "datetime" ? (typeof v === "string" ? new Date(v) : null) : v;
  }
  return row;
}

function tableOf(def: CollectionDef): Table {
  const t = TABLES[def.key];
  if (!t) throw new Error(`No table for ${def.key}`);
  return t;
}

function changed() {
  revalidateTag(PORTAL_DATA_TAG, { expire: 0 });
}

// ---------------------------------------------------------------- Lists

export async function listRecords(def: CollectionDef): Promise<Values[]> {
  if (isUserCollection(def)) return listUsers(def);
  if (def.store === "sanity") return listContent(def);
  const { table, order, limit } = tableOf(def);
  const q = db().select().from(table).orderBy(...order(cols(table)));
  const rows = (await (limit ? q.limit(limit) : q)) as Record<string, unknown>[];
  // Never send the rate-limit hash to the browser.
  return rows.map((r) => {
    const out = toJson(r);
    delete out.ipHash;
    return out;
  });
}

export async function getRecord(def: CollectionDef, id: string): Promise<Values | null> {
  if (isUserCollection(def)) return getUser(def, id);
  if (def.store === "sanity") return getContent(def, id);
  const { table } = tableOf(def);
  const [row] = (await db().select().from(table).where(eq(cols(table).id!, id)).limit(1)) as Record<string, unknown>[];
  if (row) {
    const out = toJson(row);
    delete out.ipHash;
    return out;
  }
  // Brand rules exist for every brand, saved or not.
  if (def.kind === "keyed" && def.fixedIds?.some((f) => f.id === id)) return { ...defaultValues(def), id };
  return null;
}

/** Things a single field can't check: unique codes, one settings row per product. */
async function uniqueErrors(def: CollectionDef, values: Values, id: string | null): Promise<Record<string, string>> {
  const notThis = (c: Record<string, PgColumn>) => (id ? ne(c.id!, id) : undefined);
  const taken = async (table: PgTable, where: SQL | undefined) => (await db().select({ id: cols(table).id! }).from(table).where(where).limit(1)).length > 0;

  if (def.key === "discountCodes" && typeof values.code === "string") {
    const c = cols(discountCodes);
    if (await taken(discountCodes, and(eq(c.code!, values.code), notThis(c)))) return { code: "Another discount code already uses this" };
  }
  if (def.key === "productSettings" && typeof values.productId === "number") {
    const c = cols(productSettings);
    const where = and(eq(c.store!, String(values.store)), eq(c.productId!, values.productId), eq(c.variationId!, Number(values.variationId ?? 0)), notThis(c));
    if (await taken(productSettings, where)) return { product: "This product already has settings. Edit those instead." };
  }
  return {};
}

const invalid = (errors: Record<string, string>): SaveResult => ({ ok: false, status: 400, error: Object.values(errors)[0] ?? "Check the form", errors });

export async function createRecord(user: User, def: CollectionDef, input: Values, mode?: SaveMode): Promise<SaveResult> {
  if (def.kind !== "list" || !def.canCreate) return { ok: false, status: 400, error: `New ${def.singular.toLowerCase()}s can't be created here` };
  if (isUserCollection(def)) return createUser(user, def, input);
  if (def.store === "sanity") return saveContent(user, def, null, input, undefined, mode);
  const { values, errors } = cleanValues(def, input);
  if (Object.keys(errors).length) return invalid(errors);
  const unique = await uniqueErrors(def, values, null);
  if (Object.keys(unique).length) return invalid(unique);

  const id = randomUUID();
  const { table } = tableOf(def);
  await db().insert(table).values({ ...toRow(def, values), id } as never);
  changed();
  await audit(user, `data.create`, `${def.key}:${id}`, { summary: def.row?.(values).title });
  return { ok: true, id, record: (await getRecord(def, id))! };
}

/**
 * Save changes to one record. `baseUpdatedAt` is when the admin's copy was loaded: if someone
 * else saved since, nothing is written and they're asked to reload (409).
 */
export async function updateRecord(user: User, def: CollectionDef, id: string, input: Values, baseUpdatedAt?: string, mode?: SaveMode): Promise<SaveResult> {
  if (isUserCollection(def)) return updateUser(user, def, id, input);
  if (def.store === "sanity") return saveContent(user, def, id, input, baseUpdatedAt, mode);
  const existing = await getRecord(def, id);
  if (!existing) return { ok: false, status: 404, error: `This ${def.singular.toLowerCase()} no longer exists` };
  const saved = typeof existing.updatedAt === "string";
  if (saved && baseUpdatedAt && existing.updatedAt !== baseUpdatedAt) {
    return { ok: false, status: 409, error: "Someone else saved changes to this since you opened it. Reload to see them, then make your change again." };
  }
  const { values, errors } = cleanValues(def, input, existing);
  if (Object.keys(errors).length) return invalid(errors);
  const unique = await uniqueErrors(def, values, id);
  if (Object.keys(unique).length) return invalid(unique);

  const { table } = tableOf(def);
  const row = { ...toRow(def, values), updatedAt: new Date() };
  if (def.kind === "keyed" && !saved) await db().insert(table).values({ ...row, id } as never);
  else await db().update(table).set(row as never).where(eq(cols(table).id!, id));
  changed();
  await audit(user, `data.update`, `${def.key}:${id}`, { fields: valueFields(def).filter((f) => JSON.stringify(existing[f.name] ?? null) !== JSON.stringify(values[f.name] ?? null)).map((f) => f.name) });
  return { ok: true, id, record: (await getRecord(def, id))! };
}

export type ActionResult = { ok: true; message: string } | { ok: false; status: 400 | 404; error: string };

/** One of the collection's `actions` buttons, on one saved record. */
export async function runRecordAction(user: User, def: CollectionDef, id: string, action: string): Promise<ActionResult> {
  if (!def.actions?.some((a) => a.id === action)) return { ok: false, status: 400, error: "Unknown action" };
  if (action === "welcome" && isUserCollection(def)) return sendWelcome(user, def, id);
  return { ok: false, status: 400, error: "Unknown action" };
}

/**
 * Delete moves the record to Studio → Trash (src/lib/trash.ts): the whole row is copied there
 * and removed from its table in one step, so it's never in both places or in neither.
 */
export async function deleteRecord(user: User, def: CollectionDef, id: string): Promise<SaveResult> {
  if (!def.canDelete) return { ok: false, status: 400, error: `${def.title} can't be deleted` };
  if (def.store === "sanity") return deleteContent(user, def, id);
  const existing = await getRecord(def, id);
  if (!existing) return { ok: false, status: 404, error: `This ${def.singular.toLowerCase()} no longer exists` };
  const { table } = tableOf(def);
  const c = cols(table);
  // The raw row (getRecord leaves out the rate-limit hash), so a restore puts back exactly this.
  const [row] = (await db().select().from(table).where(eq(c.id!, id)).limit(1)) as Record<string, unknown>[];
  if (!row) return { ok: false, status: 404, error: `This ${def.singular.toLowerCase()} no longer exists` };
  const title = (def.row?.(existing).title || def.singular).slice(0, 200);
  await db().batch([
    db().insert(trashItems).values({
      id: randomUUID(),
      source: "data",
      kind: def.key,
      itemId: id,
      title,
      data: toJson(row),
      deletedById: user.id,
      deletedByEmail: user.email,
      expiresAt: trashExpiry(),
    }),
    db().delete(table).where(eq(c.id!, id)),
  ]);
  changed();
  await audit(user, `data.delete`, `${def.key}:${id}`, { summary: title, trash: true });
  return { ok: true, id, record: existing };
}

/** A trashed row → database row: only columns the table still has, ISO strings back to dates. */
function fromJson(table: PgTable, data: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [key, col] of Object.entries(cols(table))) {
    if (!(key in data)) continue;
    const v = data[key];
    row[key] = col.dataType === "date" && typeof v === "string" ? new Date(v) : v;
  }
  return row;
}

/**
 * Put a trashed record back in its table and take it out of the trash, in one step. Refused
 * when something now clashes with it (the same id, the same discount code, settings for the
 * same product): the admin sorts that out first, and the record stays in the trash meanwhile.
 */
export async function restoreTrashedRecord(user: User, item: { id: string; kind: string; itemId: string; data: Record<string, unknown> }): Promise<TrashResult> {
  const fail = (error: string): TrashResult => ({ id: item.id, ok: false, error });
  const def = getCollection(item.kind);
  if (!def || def.kind !== "list" || !TABLES[def.key]) return fail("This kind of item can't be restored any more.");
  if (!can(user, def.capability ?? "content.edit")) return fail("Your portal role can't restore this.");
  const noun = def.singular.toLowerCase();
  if (await getRecord(def, item.itemId)) return fail(`This ${noun} already exists again. Delete it from the trash instead.`);
  const clash = await uniqueErrors(def, item.data, item.itemId);
  if (clash.code) return fail(`Another discount code now uses “${String(item.data.code)}”. Change or delete that one first, then restore this.`);
  if (clash.product) return fail("This product has newer settings. Delete those first, then restore these.");

  const { table } = tableOf(def);
  await db().batch([
    db().insert(table).values({ ...fromJson(table, item.data), id: item.itemId } as never),
    db().delete(trashItems).where(eq(trashItems.id, item.id)),
  ]);
  changed();
  await audit(user, "data.restore", `${def.key}:${item.itemId}`, { summary: def.row?.(item.data).title });
  return { id: item.id, ok: true };
}

// ---------------------------------------------------------------- Settings (one object each)

/** Settings as Studio sees them: secret fields show only whether they're saved (maskSecrets). */
export async function getSettingsForStudio(def: CollectionDef): Promise<Values> {
  if (def.store === "sanity") return getContentSettings(def);
  return maskSecrets(def, await getSettingsRecord(def));
}

/** The full settings, secrets included. Server only: never send this to the browser. */
export async function getSettingsRecord(def: CollectionDef): Promise<Values> {
  const [row] = await db().select().from(portalSettings).where(eq(portalSettings.key, def.key)).limit(1);
  // Defaults first, so a field added later still has a value.
  return { ...defaultValues(def), ...(row?.value ?? {}), ...(row ? { updatedAt: row.updatedAt.toISOString() } : {}) };
}

export async function saveSettingsRecord(user: User, def: CollectionDef, input: Values, baseUpdatedAt?: string, mode?: SaveMode): Promise<SaveResult> {
  if (def.store === "sanity") return saveContent(user, def, def.key, input, baseUpdatedAt, mode);
  const existing = await getSettingsRecord(def);
  if (typeof existing.updatedAt === "string" && baseUpdatedAt && existing.updatedAt !== baseUpdatedAt) {
    return { ok: false, status: 409, error: "Someone else saved these settings since you opened them. Reload to see their changes, then make yours again." };
  }
  const { values, errors } = cleanValues(def, input, existing);
  if (Object.keys(errors).length) return invalid(errors);
  const now = new Date();
  await db()
    .insert(portalSettings)
    .values({ key: def.key, value: values, updatedAt: now })
    .onConflictDoUpdate({ target: portalSettings.key, set: { value: values, updatedAt: now } });
  changed();
  await audit(user, "settings.update", `settings:${def.key}`, { fields: valueFields(def).filter((f) => JSON.stringify(existing[f.name] ?? null) !== JSON.stringify(values[f.name] ?? null)).map((f) => f.name) });
  return { ok: true, id: def.key, record: await getSettingsForStudio(def) };
}

/** Count of contact messages still marked New, for Studio's statistics page. */
export async function newMessageCount(): Promise<number> {
  const [r] = await db().select({ n: sql<number>`count(*)::int` }).from(contactMessages).where(eq(contactMessages.status, "new"));
  return r?.n ?? 0;
}

// ---------------------------------------------------------------- Bulk actions

/**
 * One action on many records (Studio's list checkboxes): "delete" moves each to the trash;
 * anything else is one of the collection's `bulk` changes, saved through updateRecord so it's
 * checked, audited and conflict-free exactly like a save from the form. One result per id, so
 * a record that can't take the change doesn't stop the rest.
 */
export async function bulkRecords(user: User, def: CollectionDef, ids: string[], action: string): Promise<TrashResult[]> {
  const change = action === "delete" ? null : def.bulk?.find((a) => a.id === action);
  if (action !== "delete" && !change) return ids.map((id) => ({ id, ok: false, error: "Unknown action" }));
  const results: TrashResult[] = [];
  for (const id of ids) {
    const r = change ? await updateRecord(user, def, id, change.values) : await deleteRecord(user, def, id);
    results.push(r.ok ? { id, ok: true } : { id, ok: false, error: r.error });
  }
  return results;
}
