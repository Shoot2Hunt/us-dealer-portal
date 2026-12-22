import { redirect } from "next/navigation";

/** Dealer tiers moved to Dealers & admins → Dealer tiers. Keeps old links working. */
export default function TiersPage() {
  redirect("/admin/dealers?tab=tiers");
}
