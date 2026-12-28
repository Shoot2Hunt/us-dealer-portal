import { count, eq } from "drizzle-orm";
import { requireCapability } from "@/lib/auth/session";
import { db, inventory } from "@/lib/db";
import { getCatalogSettings } from "@/lib/portal-data";
import { CatalogForm } from "./catalog-form";

/** Admin → Settings → Catalog: what dealers are shown. */
export default async function CatalogSettingsPage() {
  await requireCapability("settings.manage");
  const [settings, [backorder]] = await Promise.all([
    getCatalogSettings(),
    db().select({ n: count() }).from(inventory).where(eq(inventory.stockStatus, "onbackorder")).catch(() => [{ n: 0 }]),
  ]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Catalog</h1>
        <p className="text-sm text-muted">
          What dealers see on Inventory and product pages. Changes apply on their next page load.
          {backorder && backorder.n > 0 && <> {backorder.n.toLocaleString()} item{backorder.n === 1 ? " is" : "s are"} on backorder right now.</>}
        </p>
      </div>
      <CatalogForm initial={settings} />
    </div>
  );
}
