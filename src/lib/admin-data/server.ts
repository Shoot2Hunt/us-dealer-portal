import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, ne, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { revalidateTag } from "next/cache";
import { brandRules, contactMessages, customPlugins, db, discountCodes, portalSettings, productSettings, promotions, type User } from "@/lib/db";
import { audit } from "@/lib/audit";
import { PORTAL_DATA_TAG } from "@/lib/portal-data";
import { cleanValues, defaultValues, valueFields, type CollectionDef, type Values } from "./defs";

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
  customPlugins: { table: customPlugins, order: (c) => [desc(c.updatedAt!)] },
};

export type SaveResult =
  | { ok: true; id: string; record: Values }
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

/** Things a single field can't check: unique codes, one settings row per product, unique app slugs. */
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
    if (await taken(productSettings, where)) return { product: "This product already has settings. Open them from Catalog → Products." };
  }
  if (def.key === "customPlugins" && typeof values.slug === "string" && values.kind !== "script") {
    const c = cols(customPlugins);
    if (await taken(customPlugins, and(eq(c.slug!, values.slug), ne(c.kind!, "script"), notThis(c)))) return { slug: "Another app already uses this slug" };
  }
  return {};
}

const invalid = (errors: Record<string, string>): SaveResult => ({ ok: false, status: 400, error: Object.values(errors)[0] ?? "Check the form", errors });

export async function createRecord(user: User, def: CollectionDef, input: Values): Promise<SaveResult> {
  if (def.kind !== "list" || !def.canCreate) return { ok: false, status: 400, error: `New ${def.singular.toLowerCase()}s can't be created here` };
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
export async function updateRecord(user: User, def: CollectionDef, id: string, input: Values, baseUpdatedAt?: string): Promise<SaveResult> {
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

export async function deleteRecord(user: User, def: CollectionDef, id: string): Promise<SaveResult> {
  if (!def.canDelete) return { ok: false, status: 400, error: `${def.title} can't be deleted` };
  const existing = await getRecord(def, id);
  if (!existing) return { ok: false, status: 404, error: `This ${def.singular.toLowerCase()} no longer exists` };
  const { table } = tableOf(def);
  await db().delete(table).where(eq(cols(table).id!, id));
  changed();
  await audit(user, `data.delete`, `${def.key}:${id}`, { summary: def.row?.(existing).title });
  return { ok: true, id, record: existing };
}

// ---------------------------------------------------------------- Settings (one object each)

export async function getSettingsRecord(def: CollectionDef): Promise<Values> {
  const [row] = await db().select().from(portalSettings).where(eq(portalSettings.key, def.key)).limit(1);
  // Defaults first, so a field added later still has a value.
  return { ...defaultValues(def), ...(row?.value ?? {}), ...(row ? { updatedAt: row.updatedAt.toISOString() } : {}) };
}

export async function saveSettingsRecord(user: User, def: CollectionDef, input: Values, baseUpdatedAt?: string): Promise<SaveResult> {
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
  return { ok: true, id: def.key, record: await getSettingsRecord(def) };
}

/** Count of contact messages still marked New, for Studio's statistics page. */
export async function newMessageCount(): Promise<number> {
  const [r] = await db().select({ n: sql<number>`count(*)::int` }).from(contactMessages).where(eq(contactMessages.status, "new"));
  return r?.n ?? 0;
}
