import Link from "next/link";
import { requireCapability } from "@/lib/auth/session";
import { RecordListPage } from "../_ui/record-list-page";

export const metadata = { title: "Promotions · Admin" };

/** Every promotion, in the order dealers see them. */
export default async function AdminPromotionsPage({ searchParams }: PageProps<"/admin/promotions">) {
  await requireCapability("content.edit");
  return (
    <RecordListPage collection="promotions" base="/admin/promotions" title="Promotions" searchParams={searchParams}>
      What dealers see on the <Link href="/promotions" className="text-accent hover:underline">Promotions page</Link>. Changes show up right away.
    </RecordListPage>
  );
}
