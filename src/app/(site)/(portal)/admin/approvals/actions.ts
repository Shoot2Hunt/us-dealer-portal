"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCapability } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { approveOrder, rejectOrder } from "@/lib/approve-order";
import { eq } from "drizzle-orm";
import { db, orders } from "@/lib/db";
import { approvePendingDealer } from "@/lib/dealer-accounts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where to go after: back to the approvals list, or the order's own page. Results ride along as ?done= / ?problem=. */
function finish(orderId: string, from: FormDataEntryValue | null, r: { done: string[]; problems: string[] }): never {
  revalidatePath("/admin/approvals");
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/orders");
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/billing");
  revalidatePath("/admin", "layout");
  const q = new URLSearchParams();
  r.done.forEach((d) => q.append("done", d));
  r.problems.forEach((p) => q.append("problem", p));
  if (from === "list") q.set("tab", "approvals");
  redirect(`${from === "list" ? "/admin/orders" : `/admin/orders/${orderId}`}?${q}`);
}

/** Approve a pending order: captures its card authorizations and releases it to the brands. */
export async function approveOrderAction(form: FormData) {
  const admin = await requireCapability("orders.approve");
  const orderId = String(form.get("orderId") ?? "");
  if (!UUID.test(orderId)) return;
  const r = await approveOrder(orderId, { by: admin.email });
  // A new dealer's order: approving it approves the dealer too (their FFL/SOT were shown on
  // the approvals screen). Only once the order itself went through.
  const [o] = await db().select({ userId: orders.userId, status: orders.status }).from(orders).where(eq(orders.id, orderId));
  if (o && o.status !== "pending_approval" && (await approvePendingDealer(o.userId, admin))) r.done.push("Dealer account approved (SOT marked verified) and the dealer emailed");
  await audit(admin, "order.approve", `order:${orderId}`, { ok: r.ok, done: r.done, problems: r.problems });
  finish(orderId, form.get("from"), r);
}

/** Reject a pending order: voids its payments, cancels the WooCommerce orders and emails the dealer. */
export async function rejectOrderAction(form: FormData) {
  const admin = await requireCapability("orders.approve");
  const orderId = String(form.get("orderId") ?? "");
  if (!UUID.test(orderId)) return;
  const reason = String(form.get("reason") ?? "").trim().slice(0, 500) || undefined;
  const r = await rejectOrder(orderId, { by: admin.email, reason });
  await audit(admin, "order.reject", `order:${orderId}`, { reason, ok: r.ok, done: r.done, problems: r.problems });
  finish(orderId, form.get("from"), r);
}
