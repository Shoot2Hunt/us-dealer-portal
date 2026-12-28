import { requireCapability } from "@/lib/auth/session";
import { loadPickItems, loadPromotion } from "../load";
import { PromotionForm } from "../promotion-form";

export const metadata = { title: "New promotion · Admin" };

/** A blank promotion, or a copy of another one (?from=<id>), which starts turned off. */
export default async function NewPromotionPage({ searchParams }: PageProps<"/admin/promotions/new">) {
  const [admin, { from }] = await Promise.all([requireCapability("content.edit"), searchParams]);
  const [items, source] = await Promise.all([loadPickItems(admin), typeof from === "string" ? loadPromotion(from) : null]);
  const copy = source ? { ...source, title: `${source.title} (copy)`.slice(0, 80), active: false } : null;
  return <PromotionForm id={null} initial={copy} items={items} />;
}
