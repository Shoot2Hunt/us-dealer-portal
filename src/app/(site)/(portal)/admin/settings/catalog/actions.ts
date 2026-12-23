"use server";

import { revalidateTag } from "next/cache";
import { db, portalSettings } from "@/lib/db";
import { requireCapability } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { CATALOG_SETTINGS_KEY, PORTAL_DATA_TAG, type CatalogSettings } from "@/lib/portal-data";

/** Admin → Settings → Catalog. Saves the whole settings object; returns what was saved. */
export async function saveCatalogSettings(input: CatalogSettings): Promise<{ ok: true; settings: CatalogSettings } | { ok: false; error: string }> {
  const admin = await requireCapability("settings.manage");
  const value: CatalogSettings = { hideBackorder: input?.hideBackorder === true };
  try {
    const now = new Date();
    await db()
      .insert(portalSettings)
      .values({ key: CATALOG_SETTINGS_KEY, value, updatedAt: now })
      .onConflictDoUpdate({ target: portalSettings.key, set: { value, updatedAt: now } });
  } catch (err) {
    console.error("[catalog settings] save failed", err);
    return { ok: false, error: "Couldn't save. Please try again." };
  }
  // Dealers see the change on their next page load.
  revalidateTag(PORTAL_DATA_TAG, { expire: 0 });
  await audit(admin, "settings.update", `settings:${CATALOG_SETTINGS_KEY}`, { fields: ["hideBackorder"], hideBackorder: value.hideBackorder });
  return { ok: true, settings: value };
}
