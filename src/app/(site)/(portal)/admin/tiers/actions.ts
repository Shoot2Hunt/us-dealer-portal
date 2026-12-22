"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { requireCapability } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { cleanTiers, getTiers, saveTiers, TIERS_TAG, type TierInput } from "@/lib/tiers";

export type TiersState = { at: number; message?: string; error?: string } | null;

/** Save every tier from Admin → Dealer tiers. The form sends them as JSON in `tiers`. */
export async function saveTiersAction(_prev: TiersState, form: FormData): Promise<TiersState> {
  const admin = await requireCapability("tiers.manage");
  let input: TierInput[];
  try {
    const raw = JSON.parse(String(form.get("tiers") ?? "[]")) as unknown;
    if (!Array.isArray(raw)) throw new Error("not a list");
    input = raw.map((t: Record<string, unknown>) => ({
      id: typeof t?.id === "string" ? t.id : undefined,
      name: String(t?.name ?? ""),
      minSpend: Number(t?.minSpend),
      percentOff: Number(t?.percentOff),
    }));
  } catch {
    return { at: Date.now(), error: "Couldn't read the tiers. Reload the page and try again." };
  }

  const cleaned = cleanTiers(input);
  if ("error" in cleaned) return { at: Date.now(), error: cleaned.error };

  const before = await getTiers();
  await saveTiers(cleaned.tiers);
  await audit(admin, "tiers.save", undefined, {
    before: before.map(({ name, minSpend, percentOff }) => ({ name, minSpend, percentOff })),
    after: cleaned.tiers.map(({ name, minSpend, percentOff }) => ({ name, minSpend, percentOff })),
  });

  revalidateTag(TIERS_TAG, { expire: 0 });
  // Tiers show on these pages and price everything dealers see.
  revalidatePath("/admin", "layout");
  revalidatePath("/admin/dealers");
  revalidatePath("/inventory", "layout");
  revalidatePath("/account");
  return { at: Date.now(), message: "Tiers saved. Dealers see the new tiers and prices on their next page load." };
}
