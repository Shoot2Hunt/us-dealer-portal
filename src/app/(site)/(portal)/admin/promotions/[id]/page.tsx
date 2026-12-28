import { notFound } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { loadPickItems, loadPromotion } from "../load";
import { PromotionForm } from "../promotion-form";

export const metadata = { title: "Edit promotion · Admin" };

export default async function EditPromotionPage({ params }: PageProps<"/admin/promotions/[id]">) {
  const [admin, { id }] = await Promise.all([requireCapability("content.edit"), params]);
  const [items, promotion] = await Promise.all([loadPickItems(admin), loadPromotion(id)]);
  if (!promotion) notFound();
  return <PromotionForm id={id} initial={promotion} items={items} />;
}
