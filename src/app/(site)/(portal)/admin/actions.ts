"use server";

import { revalidatePath } from "next/cache";
import { and, eq, or } from "drizzle-orm";
import { accessRequests, db, licenseDocuments, orderLines, orders, payments, storeCustomers, storeOrders, users, type Address, type User } from "@/lib/db";
import { issueSetupToken, requireAdmin, requireCapability, signOutOtherSessions } from "@/lib/auth/session";
import { can, canManageBrand, isAdminRole, roleLabel, type AdminRole } from "@/lib/auth/roles";
import { inviteStudioMember, removeStudioMember } from "@/sanity/members";
import { CLEARED_TWO_FACTOR } from "@/lib/auth/two-factor";
import { appUrl, resendLoggedEmail, sendEmail, type EmailMessage } from "@/lib/email";
import { accessDenied, adminInvite, emailChanged, net30Approved, net30Declined, setupLinkResent, twoFactorDisabled, welcomeApproved } from "@/lib/email-templates";
import { NET30_DAYS } from "@/lib/payment-terms";
import { getPaymentSettings } from "@/lib/portal-data";
import { errorMessage } from "@/lib/errors";
import { releaseIfPaid } from "@/lib/orders";
import { cancelPortalOrder } from "@/lib/cancel-order";
import { redirect } from "next/navigation";
import { createWooOrder } from "@/lib/woo/orders";
import { isStoreKey, storeName } from "@/lib/woo/stores";
import { syncStore } from "@/lib/woo/sync";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { approvePendingDealer, closePendingDealer } from "@/lib/dealer-accounts";
import { dealerDeleteBlockers, deleteDealerAccount } from "@/lib/dealer-delete";
import { isPendingDealer } from "@/lib/auth/roles";
import { getTiers } from "@/lib/tiers";
import { dealers as dealersDef, valueFields } from "@/lib/admin-data/defs";
import { createUser } from "@/lib/admin-data/users";
import { claimLicenseUploadsForUser, findUnclaimedUploads } from "@/lib/license-docs";
import { uploadTokenHash } from "@/lib/upload-session";
import { onNetTerms, syncWooNet30Role } from "@/lib/woo/customer-role";
import { changeInvoice, runAutoDebit } from "@/lib/auto-debit";
import { cents, dollars } from "@/lib/invoices";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A yyyy-mm-dd date from a form, or null. Anything else is dropped rather than stored. */
const formDate = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return DATE.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
};

/**
 * Issue a fresh 7-day set-password link and email it using the given template.
 * Failures are recorded in the email log (/admin/emails) rather than thrown.
 */
async function sendSetupLink(user: User, kind: string, template: (setPasswordUrl: string) => Promise<Omit<EmailMessage, "to">>) {
  const token = await issueSetupToken(user.id);
  return sendEmail({ to: user.email, kind, sensitive: true, ...(await template(appUrl(`/set-password?token=${token}`))) });
}

/** Back to the requests list with a message, like the order approvals screen. */
function backToRequests(kind: "done" | "problem", message: string): never {
  revalidatePath("/admin/dealers");
  revalidatePath("/admin");
  redirect(`/admin/dealers?${new URLSearchParams({ tab: "requests", [kind]: message })}`);
}

export async function approveRequest(form: FormData) {
  const admin = await requireCapability("requests.manage");
  const id = String(form.get("id"));
  if (!UUID.test(id)) backToRequests("problem", "That request link is broken. Reload the page and try again.");
  const [req] = await db().select().from(accessRequests).where(eq(accessRequests.id, id));
  if (!req || req.status !== "pending") backToRequests("problem", "That request was already handled, maybe by another admin.");
  if (!canManageBrand(admin, req.brandSlug)) backToRequests("problem", `You can only approve requests for your own brand, not ${storeName(req.brandSlug)}.`);

  const sotVerified = form.get("sotVerified") === "on";
  const sotExpires = formDate(form.get("sotExpires"));
  const [existing] = await db().select().from(users).where(eq(users.email, req.email));
  // Anyone can submit a request with any email. Never let one touch an admin account.
  if (existing && existing.role !== "dealer") {
    backToRequests(
      "problem",
      `${req.email} already belongs to a ${roleLabel(existing.role)} account, so this request can't be approved: that would turn the admin account into a dealer account. Deny it, and ask them to apply with a different email.`,
    );
  }
  // Signed up through Request access and maybe already ordering: approve the account they have.
  if (existing && isPendingDealer(existing)) {
    await db().update(users).set({ status: "active", fflNumber: req.fflNumber, fflExpires: req.fflExpires }).where(eq(users.id, existing.id));
    // A password set already: they get the approval email. Not yet: a fresh link, as before.
    await approvePendingDealer(existing.id, admin, { sotVerified, sotExpires, notify: Boolean(existing.passwordHash) });
    await db().update(accessRequests).set({ status: "approved", handledBy: admin.id, handledAt: new Date() }).where(eq(accessRequests.id, id));
    await db().update(licenseDocuments).set({ userId: existing.id }).where(eq(licenseDocuments.accessRequestId, id));
    if (!existing.passwordHash) await sendSetupLink(existing, "onboarding.welcome", (setPasswordUrl) => welcomeApproved({ name: existing.name, brandName: storeName(req.brandSlug), setPasswordUrl }));
    await audit(admin, "access_request.approve", `user:${existing.id}`, { requestId: id, brand: req.brandSlug, email: req.email, sotVerified, pendingAccount: true });
    backToRequests("done", `${req.company} approved. Their held orders are still in Orders → Approvals.`);
  }
  const [user] = existing
    ? await db().update(users).set({ status: "active", fflNumber: req.fflNumber, fflExpires: req.fflExpires, sotVerified, sotExpires }).where(eq(users.id, existing.id)).returning()
    : await db()
        .insert(users)
        .values({
          email: req.email, name: req.name, company: req.company, phone: req.phone, role: "dealer",
          fflNumber: req.fflNumber, fflExpires: req.fflExpires, sotVerified, sotExpires, approvedBy: admin.id,
        })
        .returning();
  await db().update(accessRequests).set({ status: "approved", handledBy: admin.id, handledAt: new Date() }).where(eq(accessRequests.id, id));
  // The FFL/SOT copies now belong to the dealer, so they can view their own files.
  await db().update(licenseDocuments).set({ userId: user.id }).where(eq(licenseDocuments.accessRequestId, id));
  await sendSetupLink(user, "onboarding.welcome", (setPasswordUrl) => welcomeApproved({ name: user.name, brandName: storeName(req.brandSlug), setPasswordUrl }));
  await audit(admin, "access_request.approve", `user:${user.id}`, { requestId: id, brand: req.brandSlug, email: req.email, sotVerified });
  backToRequests("done", `${req.company} approved. We emailed ${req.email} a link to set their password.`);
}

/** A sign-in email from a form: trimmed, lower-case and valid, or null. */
function formEmail(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim().toLowerCase();
  return s.length <= 200 && z.email().safeParse(s).success ? s : null;
}

/**
 * Fix the email on a pending request (a typo, or one that clashes with an admin account) before
 * approving. The welcome email and the account then use the new address.
 */
export async function changeRequestEmail(form: FormData) {
  const admin = await requireCapability("requests.manage");
  const id = String(form.get("id"));
  if (!UUID.test(id)) backToRequests("problem", "That request link is broken. Reload the page and try again.");
  const [req] = await db().select().from(accessRequests).where(eq(accessRequests.id, id));
  if (!req || req.status !== "pending") backToRequests("problem", "That request was already handled, maybe by another admin.");
  if (!canManageBrand(admin, req.brandSlug)) backToRequests("problem", `You can only change requests for your own brand, not ${storeName(req.brandSlug)}.`);
  const email = formEmail(form.get("email"));
  if (!email) backToRequests("problem", "Enter a valid email address.");
  if (email === req.email.toLowerCase()) backToRequests("problem", `${email} is already the email on ${req.company}'s request.`);
  await db().update(accessRequests).set({ email }).where(eq(accessRequests.id, id));
  await audit(admin, "access_request.change_email", `request:${id}`, { brand: req.brandSlug, from: req.email, to: email });
  backToRequests("done", `${req.company}'s request now uses ${email}. Approving will email that address.`);
}

export async function denyRequest(form: FormData) {
  const admin = await requireCapability("requests.manage");
  const id = String(form.get("id"));
  if (!UUID.test(id)) backToRequests("problem", "That request link is broken. Reload the page and try again.");
  const [req] = await db().select().from(accessRequests).where(eq(accessRequests.id, id));
  if (!req || req.status !== "pending") backToRequests("problem", "That request was already handled, maybe by another admin.");
  if (!canManageBrand(admin, req.brandSlug)) backToRequests("problem", `You can only handle requests for your own brand, not ${storeName(req.brandSlug)}.`);
  await db().update(accessRequests).set({ status: "denied", handledBy: admin.id, handledAt: new Date() }).where(eq(accessRequests.id, id));
  // Signed up already: close the account and reject the orders it has waiting.
  const closed = await closePendingDealer(req.email, admin.email);
  if (form.get("notify") === "on") {
    await sendEmail({ to: req.email, kind: "access_request.denied", ...(await accessDenied({ name: req.name, brandName: storeName(req.brandSlug) })) });
  }
  await audit(admin, "access_request.deny", `request:${id}`, { brand: req.brandSlug, email: req.email, accountClosed: closed.closed, ordersRejected: closed.rejected });
  if (closed.problems.length) backToRequests("problem", `${req.company}'s request was denied and their account closed, but: ${closed.problems.join(" ")}`);
  const extra = closed.closed ? `, their account closed${closed.rejected ? ` and ${closed.rejected} held order${closed.rejected === 1 ? "" : "s"} rejected` : ""}` : "";
  backToRequests("done", `${req.company}'s request was denied${extra}${form.get("notify") === "on" ? ". They were emailed" : ""}.`);
}

/**
 * Licence dates, SOT verification, brand access and suspension. Super admins only: these
 * decide what a dealer may legally order, across every brand.
 */
export async function updateDealer(form: FormData) {
  const admin = await requireCapability("dealers.edit");
  const id = String(form.get("id"));
  if (!UUID.test(id)) return;
  const brands = form.getAll("allowedBrands").map(String).filter(isStoreKey);
  // Net terms: whole days 1–180, credit limit in dollars. Blank = no terms / no limit.
  const termsRaw = String(form.get("paymentTermsDays") ?? "").trim();
  const termsDays = /^\d{1,3}$/.test(termsRaw) && Number(termsRaw) >= 1 && Number(termsRaw) <= 180 ? Number(termsRaw) : null;
  const limitRaw = String(form.get("creditLimit") ?? "").replace(/[$,\s]/g, "");
  const creditLimit = /^\d{1,9}(\.\d{1,2})?$/.test(limitRaw) ? Number(limitRaw).toFixed(2) : null;
  // Tier: blank = automatic from spend; otherwise one of the current tiers' ids.
  const tierRaw = String(form.get("tierOverride") ?? "");
  const tierOverride = tierRaw && (await getTiers()).some((t) => t.id === tierRaw) ? tierRaw : null;
  const changes = {
    tierOverride,
    paymentTermsDays: termsDays,
    creditLimit: termsDays === null ? null : creditLimit,
    status: form.get("status") === "suspended" ? ("suspended" as const) : ("active" as const),
    fflExpires: formDate(form.get("fflExpires")),
    sotVerified: form.get("sotVerified") === "on",
    sotExpires: formDate(form.get("sotExpires")),
    allowedBrands: brands.length ? brands : null,
  };
  const [before] = await db().select({ paymentTermsDays: users.paymentTermsDays }).from(users).where(and(eq(users.id, id), eq(users.role, "dealer")));
  const [updated] = await db()
    .update(users)
    .set(changes)
    .where(and(eq(users.id, id), eq(users.role, "dealer")))
    .returning();
  if (!before || !updated) dealersNotice("That dealer no longer exists. Reload the page.", false);
  await audit(admin, "dealer.update", `user:${id}`, changes);
  revalidatePath("/admin/tiers");
  // On or off Net terms: the store's Net 30 Dealer role follows.
  const woo = onNetTerms(before) !== onNetTerms(updated) ? await syncWooNet30Role(updated) : { ok: true as const };
  if (!woo.ok) dealersNotice(`Saved, but: ${woo.message}`, false, id);
  dealersNotice("Saved.", true, id);
}

/**
 * The optional shipping address from "Add a dealer": all blank = none; otherwise street, city,
 * a 2-letter state and a ZIP are needed (as on the Account page). The first and last name, company and phone
 * come from the dealer's own fields. Returns the address, null, or an error message.
 */
function dealerAddressFromForm(form: FormData): Address | null | string {
  const get = (k: string) => String(form.get(k) ?? "").trim().replace(/\s+/g, " ");
  const [address1, address2, city, state, postcode] = ["ship_address1", "ship_address2", "ship_city", "ship_state", "ship_postcode"].map(get);
  if (![address1, address2, city, state, postcode].some(Boolean)) return null;
  if (address1.length < 3) return "Shipping address: enter a street address, or leave the address blank.";
  if (city.length < 2) return "Shipping address: enter a city.";
  if (!/^[A-Za-z]{2}$/.test(state)) return "Shipping address: enter the state as 2 letters, e.g. TX.";
  if (!/^\d{5}(-\d{4})?$/.test(postcode)) return "Shipping address: enter a 5-digit ZIP code.";
  return {
    firstName: get("firstName"),
    lastName: get("lastName"),
    company: get("company") || undefined,
    address1: address1.slice(0, 200),
    address2: address2.slice(0, 200) || undefined,
    city: city.slice(0, 100),
    state: state.toUpperCase(),
    postcode,
    phone: get("phone") || undefined,
  };
}

/**
 * "Add a dealer" (super admins). Saved through the same code as Studio → Users → Dealers
 * (src/lib/admin-data/users.ts): unique email, approved straight away, optional welcome email.
 */
export async function createDealer(form: FormData) {
  const admin = await requireCapability("dealers.edit");
  const text = (name: string) => String(form.get(name) ?? "").trim().replace(/\s+/g, " ");
  const firstName = text("firstName");
  const lastName = text("lastName");
  if (!firstName || !lastName) dealersNotice("Enter their first and last name.", false);
  // FFL/SOT copies were uploaded from this browser as they were picked; check them before
  // creating the account, so a bad upload doesn't leave a dealer half added.
  const uploadIds = Object.fromEntries((["ffl", "sot"] as const).map((k) => [k, text(`${k}UploadId`)]).filter(([, id]) => id)) as Partial<Record<"ffl" | "sot", string>>;
  const files = Object.keys(uploadIds).length ? await findUnclaimedUploads(uploadIds as Record<"ffl" | "sot", string>, await uploadTokenHash()) : [];
  if (typeof files === "string") dealersNotice(files.replace("Your ", "The "), false);
  const address = dealerAddressFromForm(form);
  if (typeof address === "string") dealersNotice(address, false);
  const r = await createUser(admin, dealersDef, {
    name: `${firstName} ${lastName}`,
    email: text("email"),
    company: text("company"),
    phone: text("phone"),
    fflNumber: text("fflNumber"),
    fflExpires: text("fflExpires"),
    sotExpires: text("sotExpires"),
    sotVerified: form.get("sotVerified") === "on",
    status: "active",
    sendInvite: form.get("sendInvite") === "on",
    // Net 30: on terms straight away (the store gives them the Net 30 Dealer role).
    paymentTermsDays: form.get("net30") === "on" ? NET30_DAYS : null,
    // "$5,000" → 5000; blank = no limit. Only kept with Net 30 (createUser drops it otherwise).
    creditLimit: text("creditLimit").replace(/[$,\s]/g, ""),
  });
  if (!r.ok) {
    // "Email: A dealer account already uses this email", not just the bare message.
    const [field, message] = Object.entries(r.errors ?? {})[0] ?? [];
    const title = valueFields(dealersDef).find((f) => f.name === field)?.title;
    dealersNotice(title && message ? `${title}: ${message}` : r.error, false);
  }
  await claimLicenseUploadsForUser(r.id, files.map((f) => f.id));
  if (address) await db().update(users).set({ shippingAddress: address }).where(eq(users.id, r.id));
  // Tier: blank = automatic from spend; otherwise one of the current tiers (as in their card).
  const tierRaw = text("tierOverride");
  if (tierRaw && (await getTiers()).some((t) => t.id === tierRaw)) {
    await db().update(users).set({ tierOverride: tierRaw }).where(eq(users.id, r.id));
    await audit(admin, "dealer.update", `user:${r.id}`, { tierOverride: tierRaw });
    revalidatePath("/admin/tiers");
  }
  const label = String(r.record.company || r.record.name);
  const copies = files.length ? ` Saved their ${files.map((f) => f.kind.toUpperCase()).join(" and ")} ${files.length > 1 ? "copies" : "copy"}.` : "";
  const emailed = form.get("sendInvite") === "on" && !r.warning?.includes("welcome email") ? " We emailed them a welcome with a link to set their password." : "";
  dealersNotice(`Added ${label}.${copies}${emailed}${r.warning ? ` ${r.warning}` : ""}`, !r.warning, r.id);
}

/**
 * Approve a dealer's Net 30 request: puts them on Net 30 (with the credit limit typed in the
 * dealer's form, if any) and emails them. Sent from the "Net 30 requested" notice.
 */
export async function approveNet30(form: FormData) {
  const admin = await requireCapability("dealers.edit");
  const id = String(form.get("id"));
  if (!UUID.test(id)) dealersNotice("That link is broken. Reload the page and try again.", false);
  const [dealer] = await db().select().from(users).where(and(eq(users.id, id), eq(users.role, "dealer")));
  if (!dealer) dealersNotice("That dealer no longer exists. Reload the page.", false);
  const label = dealer.company ?? dealer.name;
  if (dealer.paymentTermsDays !== null) dealersNotice(`${label} is already on Net ${dealer.paymentTermsDays}.`, true, id);

  const limitRaw = String(form.get("creditLimit") ?? "").replace(/[$,\s]/g, "");
  const creditLimit = /^\d{1,9}(\.\d{1,2})?$/.test(limitRaw) ? Number(limitRaw).toFixed(2) : null;
  await db().update(users).set({ paymentTermsDays: NET30_DAYS, creditLimit }).where(eq(users.id, id));
  await audit(admin, "dealer.net30.approve", `user:${id}`, { paymentTermsDays: NET30_DAYS, creditLimit });
  const woo = await syncWooNet30Role({ ...dealer, paymentTermsDays: NET30_DAYS });

  const limitText = creditLimit ? `$${Number(creditLimit).toLocaleString("en-US", { minimumFractionDigits: 2 })}` : null;
  const sent = await sendEmail({ to: dealer.email, kind: "net30.approved", ...(await net30Approved({ name: dealer.name, creditLimit: limitText, url: appUrl("/account?tab=payments#payment-terms") })) });
  const { enableTerms } = await getPaymentSettings();
  dealersNotice(
    `${label} is approved for Net ${NET30_DAYS}${limitText ? ` with a ${limitText} credit limit` : ""}.${sent.ok ? " We emailed them." : " The email to them failed: see the Email log."}${enableTerms ? "" : " Note: ordering on terms is turned off in payment settings, so they won't see it at checkout until it's on."}${woo.ok ? "" : ` ${woo.message}`}`,
    woo.ok,
    id,
  );
}

/** Decline a dealer's Net 30 request: clears the request (they stay on ship-date auto-debit) and emails them. */
export async function declineNet30(form: FormData) {
  const admin = await requireCapability("dealers.edit");
  const id = String(form.get("id"));
  if (!UUID.test(id)) dealersNotice("That link is broken. Reload the page and try again.", false);
  const [dealer] = await db().select().from(users).where(and(eq(users.id, id), eq(users.role, "dealer")));
  if (!dealer) dealersNotice("That dealer no longer exists. Reload the page.", false);
  const label = dealer.company ?? dealer.name;
  if (!dealer.net30RequestedAt || dealer.paymentTermsDays !== null) dealersNotice(`${label} has no Net ${NET30_DAYS} request waiting.`, false, id);

  await db().update(users).set({ net30RequestedAt: null }).where(eq(users.id, id));
  await audit(admin, "dealer.net30.decline", `user:${id}`, { requestedAt: dealer.net30RequestedAt });
  const sent = await sendEmail({ to: dealer.email, kind: "net30.declined", ...(await net30Declined({ name: dealer.name, url: appUrl("/inventory") })) });
  dealersNotice(`Declined ${label}'s Net ${NET30_DAYS} request.${sent.ok ? " We emailed them." : " The email to them failed: see the Email log."}`, true, id);
}

/** The dealer quick action: suspend (signs them out at once) or reactivate. */
export async function setDealerStatus(form: FormData) {
  const admin = await requireCapability("dealers.edit");
  const id = String(form.get("id"));
  if (!UUID.test(id)) dealersNotice("That link is broken. Reload the page and try again.", false);
  const status = form.get("status") === "suspended" ? ("suspended" as const) : ("active" as const);
  const [dealer] = await db().select().from(users).where(and(eq(users.id, id), eq(users.role, "dealer")));
  if (!dealer) dealersNotice("That dealer no longer exists. Reload the page.", false);
  if (dealer.status !== status) {
    await signOutOtherSessions(dealer.id, { status });
    await audit(admin, "dealer.update", `user:${id}`, { status });
  }
  dealersNotice(`${dealer.company ?? dealer.name} is ${status === "suspended" ? "suspended and signed out" : "active again"}.`, true, id);
}

/**
 * Delete a dealer's account (src/lib/dealer-delete.ts). Refused when they have open or paid
 * orders, which must keep their owner: suspend those dealers instead.
 */
export async function deleteDealer(form: FormData) {
  const admin = await requireCapability("dealers.edit");
  const id = String(form.get("id"));
  if (!UUID.test(id)) dealersNotice("That link is broken. Reload the page and try again.", false);
  const [dealer] = await db().select().from(users).where(and(eq(users.id, id), eq(users.role, "dealer")));
  if (!dealer) dealersNotice("That dealer no longer exists. Reload the page.", false);
  const label = dealer.company ?? dealer.name;
  const blocked = (await dealerDeleteBlockers([id])).get(id);
  if (blocked) dealersNotice(`${label}: ${blocked}`, false, id);
  const deletedOrders = await deleteDealerAccount(id);
  await audit(admin, "dealer.delete", `user:${id}`, { email: dealer.email, company: dealer.company, name: dealer.name, fflNumber: dealer.fflNumber, deletedOrders });
  const withOrders = deletedOrders ? ` and ${deletedOrders} cancelled order${deletedOrders === 1 ? "" : "s"}` : "";
  dealersNotice(`Deleted ${label} (${dealer.email})${withOrders}.`, true);
}

/** Back to the Dealers section with a message, scrolled to the dealer it's about. */
function dealersNotice(message: string, ok: boolean, dealerId?: string): never {
  revalidatePath("/admin/dealers");
  redirect(`/admin/dealers?${new URLSearchParams({ [ok ? "notice" : "error"]: message, at: "dealers" })}#${dealerId ? `dealer-${dealerId}` : "dealers"}`);
}

/**
 * Change the email someone signs in with. A dealer's needs dealers.edit, an admin's admins.manage
 * (both super admins); nobody changes their own here. Both addresses are told, any unused
 * password link dies with the old address, and admins' Studio access moves to the new one.
 */
export async function changeUserEmail(form: FormData) {
  const admin = await requireAdmin();
  const id = String(form.get("id"));
  if (!UUID.test(id)) dealersNotice("That account link is broken. Reload the page and try again.", false);
  const [user] = await db().select().from(users).where(eq(users.id, id));
  if (!user) dealersNotice("That account no longer exists.", false);
  const isDealer = user.role === "dealer";
  const back: (message: string, ok: boolean) => never = (message, ok) => (isDealer ? dealersNotice(message, ok, user.id) : adminsNotice(message, ok));

  if (!can(admin, isDealer ? "dealers.edit" : "admins.manage")) back(`Only super admins can change ${isDealer ? "a dealer's" : "an admin's"} email.`, false);
  if (user.id === admin.id) back("You can't change your own sign-in email. Ask another super admin.", false);
  const email = formEmail(form.get("email"));
  if (!email) back("Enter a valid email address.", false);
  const from = user.email;
  if (email === from.toLowerCase()) back(`${email} is already ${user.name}'s email.`, false);
  const [taken] = await db().select({ role: users.role }).from(users).where(eq(users.email, email));
  if (taken) back(`${email} already belongs to another ${roleLabel(taken.role)} account. Each account needs its own email.`, false);

  // A password link sent to the old address must not keep working.
  const [updated] = await db()
    .update(users)
    .set({ email, setupTokenHash: null, setupTokenExpires: null })
    .where(eq(users.id, user.id))
    .returning()
    .catch(() => [] as User[]); // unique clash with an account made a moment ago
  if (!updated) back(`${email} already belongs to another account.`, false);

  await Promise.all([
    sendEmail({ to: from, kind: "account.email_changed", ...(await emailChanged({ name: user.name, from, to: email, toOldAddress: true })) }),
    sendEmail({ to: email, kind: "account.email_changed", ...(await emailChanged({ name: user.name, from, to: email, toOldAddress: false })) }),
  ]);
  // Never set a password? Their invite went to the old address, so send a fresh one to the new.
  const link = updated.passwordHash
    ? null
    : await sendSetupLink(updated, "onboarding.setup_link", (setPasswordUrl) => setupLinkResent({ name: updated.name, setPasswordUrl }));
  // Studio membership is by email: move it, so the old address loses access.
  let studio: { ok: boolean; message: string } | null = null;
  if (!isDealer && can(user, "content.edit")) {
    const [removed, invited] = await Promise.all([removeStudioMember(from), inviteStudioMember(email)]);
    studio = { ok: removed.ok && invited.ok, message: `Sanity Studio: ${invited.message} ${removed.ok ? "The old address lost Studio access." : removed.message}` };
  }
  await audit(admin, "user.change_email", `user:${user.id}`, { from, to: email, role: user.role });

  const parts = [
    `${user.name} now signs in with ${email}. We emailed both the old and the new address.`,
    link && (link.ok ? "They hadn't set a password yet, so we sent a new password link to the new address." : "Their new password link failed to send: use \"Send password link\"."),
    studio?.message,
  ];
  back(parts.filter(Boolean).join(" "), (link?.ok ?? true) && (studio?.ok ?? true));
}

/** Any admin may resend links to dealers; only those who manage admins to other admins. */
export async function resendSetupLink(form: FormData) {
  const admin = await requireCapability("dealers.send_link");
  const id = String(form.get("id"));
  if (!UUID.test(id)) dealersNotice("That link is broken. Reload the page and try again.", false);
  const [user] = await db().select().from(users).where(eq(users.id, id));
  if (!user) dealersNotice("That account no longer exists. Reload the page.", false);
  // Say what happened next to the dealer (or in the Admins section), like the page's other actions.
  const back: (message: string, ok: boolean) => never = (message, ok) => (user.role === "dealer" ? dealersNotice(message, ok, user.id) : adminsNotice(message, ok));
  if (user.role !== "dealer" && !can(admin, "admins.manage")) back("Only super admins can send password links to other admins.", false);
  const sent = await sendSetupLink(user, "onboarding.setup_link", (setPasswordUrl) => setupLinkResent({ name: user.name, setPasswordUrl }));
  await audit(admin, "user.resend_setup_link", `user:${id}`);
  back(
    sent.ok
      ? `Sent a new password link to ${user.email}. It expires in 7 days, and any older link no longer works.`
      : `The password link to ${user.email} failed to send: ${sent.error}. See Emails for details.`,
    sent.ok,
  );
}

/**
 * For someone who lost their phone and their recovery codes. Super admins only: turns off
 * two-step verification, signs the user out everywhere, and emails them about it.
 */
export async function resetTwoFactor(form: FormData) {
  const admin = await requireCapability("users.reset_2fa");
  const id = String(form.get("id"));
  if (!UUID.test(id) || id === admin.id) return; // use your own account page for yourself
  const [user] = await db().select().from(users).where(eq(users.id, id));
  if (!user?.totpEnabledAt) return;
  await signOutOtherSessions(user.id, CLEARED_TWO_FACTOR);
  await sendEmail({ to: user.email, kind: "2fa.disabled", ...(await twoFactorDisabled({ name: user.name, byAdmin: true })) });
  await audit(admin, "user.reset_2fa", `user:${id}`, { email: user.email });
  revalidatePath("/admin/dealers");
}

const newAdminSchema = z.object({
  email: z.email().max(200).transform((s) => s.toLowerCase()),
  name: z.string().trim().min(2).max(100),
});

/** Back to the Admins section with a message saying what happened (or what went wrong). */
function adminsNotice(message: string, ok = true): never {
  revalidatePath("/admin/dealers");
  redirect(`/admin/dealers?${new URLSearchParams({ [ok ? "notice" : "error"]: message, tab: "admins" })}#admins`);
}

/** Role and brand from an admin form. A brand admin must have a brand, or they'd see nothing. */
function roleFromForm(form: FormData): { role: AdminRole; brandSlug: string | null } | string {
  const role = String(form.get("role") ?? "");
  if (!isAdminRole(role)) return "Pick a role.";
  if (role !== "brand_admin") return { role, brandSlug: null };
  const brandSlug = String(form.get("brandSlug") ?? "");
  return isStoreKey(brandSlug) ? { role, brandSlug } : "Pick the brand this brand admin looks after.";
}

/** Would this change leave no active super admin (and so nobody able to manage admins)? */
async function lastSuperAdmin(userId: string): Promise<boolean> {
  const supers = await db().select({ id: users.id }).from(users).where(and(eq(users.role, "super_admin"), eq(users.status, "active")));
  return supers.length === 1 && supers[0].id === userId;
}

export async function createAdmin(form: FormData) {
  const admin = await requireCapability("admins.manage");
  const parsed = newAdminSchema.safeParse({ email: String(form.get("email") ?? "").trim(), name: form.get("name") });
  if (!parsed.success) adminsNotice("Enter a name (2+ characters) and a valid email address.", false);
  const picked = roleFromForm(form);
  if (typeof picked === "string") adminsNotice(picked, false);
  const { role, brandSlug } = picked;

  const [existing] = await db().select().from(users).where(eq(users.email, parsed.data.email));
  if (existing) {
    adminsNotice(
      existing.role === "dealer"
        ? `${existing.email} already has a dealer account. Use a different email for their admin account.`
        : `${existing.email} is already a ${roleLabel(existing.role)}. Change their role in the list below.`,
      false,
    );
  }
  const [user] = await db()
    .insert(users)
    .values({ email: parsed.data.email, name: parsed.data.name, role, brandSlug, approvedBy: admin.id })
    .onConflictDoNothing()
    .returning();
  if (!user) adminsNotice(`${parsed.data.email} already has an account.`, false);

  const email = await sendSetupLink(user, "onboarding.admin_invite", (setPasswordUrl) => adminInvite({ name: user.name, setPasswordUrl }));
  const studio = can(user, "content.edit") ? await inviteStudioMember(user.email) : null;
  await audit(admin, "admin.create", `user:${user.id}`, { email: user.email, role, brandSlug, studioInvite: studio?.ok });
  const emailed = email.ok ? "We emailed them a link to set their password." : "The password email failed to send: see Emails, or use \"Send password link\" below.";
  adminsNotice(`Added ${user.name} as ${roleLabel(role)}. ${emailed}${studio ? ` ${studio.message}` : ""}`, email.ok && (studio?.ok ?? true));
}

/** Change an admin's role or brand, suspend them, or take their admin access away. */
export async function updateAdmin(form: FormData) {
  const admin = await requireCapability("admins.manage");
  const id = String(form.get("id"));
  if (!UUID.test(id)) return;
  const [user] = await db().select().from(users).where(eq(users.id, id));
  if (!user || !isAdminRole(user.role)) adminsNotice("That admin no longer exists.", false);

  if (form.get("intent") === "remove") {
    if (user.id === admin.id) adminsNotice("You can't remove yourself. Ask another super admin.", false);
    if (await lastSuperAdmin(user.id)) adminsNotice("That's the only super admin. Make someone else a super admin first.", false);
    const studio = await removeStudioMember(user.email);
    // Delete the account (which also signs them out everywhere). The audit log keeps their
    // email, so their past actions stay readable. Someone who placed orders is suspended
    // instead, so those orders keep their owner.
    const [hasOrder] = await db().select({ id: orders.id }).from(orders).where(eq(orders.userId, user.id)).limit(1);
    if (hasOrder) await signOutOtherSessions(user.id, { status: "suspended" });
    else {
      await db().delete(storeCustomers).where(eq(storeCustomers.userId, user.id));
      await db().delete(users).where(eq(users.id, user.id));
    }
    await audit(admin, "admin.remove", `user:${user.id}`, { email: user.email, role: user.role, deleted: !hasOrder, studioRemoved: studio.ok });
    const what = hasOrder ? `${user.name} has orders on file, so their account was suspended instead of deleted.` : `Removed ${user.name}.`;
    adminsNotice(`${what} ${studio.message}`, studio.ok);
  }

  const picked = roleFromForm(form);
  if (typeof picked === "string") adminsNotice(picked, false);
  // The ⋯ menu's Suspend / Reactivate; otherwise the row's Status dropdown (saved with Save).
  const intent = form.get("intent");
  const status = intent === "suspend" ? ("suspended" as const) : intent === "activate" ? ("active" as const) : form.get("status") === "suspended" ? ("suspended" as const) : ("active" as const);
  const demoting = user.role === "super_admin" && (picked.role !== "super_admin" || status !== "active");
  if (demoting && user.id === admin.id) adminsNotice("You can't lower or suspend your own super admin account. Ask another super admin.", false);
  if (demoting && (await lastSuperAdmin(user.id))) adminsNotice("That's the only super admin. Make someone else a super admin first.", false);

  const changes = { role: picked.role, brandSlug: picked.brandSlug, status };
  if (changes.role === user.role && changes.brandSlug === user.brandSlug && changes.status === user.status) adminsNotice("Nothing to change.");
  // A new role or a suspension takes effect now: old sessions carry the old role.
  await signOutOtherSessions(user.id, changes);
  const hadStudio = can(user, "content.edit");
  const studio = !hadStudio && can(changes, "content.edit") ? await inviteStudioMember(user.email) : null;
  await audit(admin, "admin.update", `user:${user.id}`, { from: { role: user.role, brandSlug: user.brandSlug, status: user.status }, to: changes });
  adminsNotice(`Updated ${user.name}: ${roleLabel(changes.role)}${changes.status === "suspended" ? ", suspended" : ""}.${studio ? ` ${studio.message}` : ""}`, studio?.ok ?? true);
}

/**
 * Marking a check received releases the brand it paid (or, for older orders, the whole order)
 * to ship, so it is a super-admin (finance) action, not a brand admin one.
 */
export async function markCheckReceived(form: FormData) {
  const admin = await requireCapability("payments.record");
  const paymentId = Number(form.get("paymentId"));
  if (!Number.isSafeInteger(paymentId)) return;
  // A check for an order waiting on one, or a check mailed in for an invoice (net terms).
  const [p] = await db()
    .update(payments)
    .set({ method: "check", status: "received", updatedAt: new Date() })
    .where(
      and(
        eq(payments.id, paymentId),
        or(and(eq(payments.method, "check"), eq(payments.status, "awaiting_check")), and(eq(payments.method, "terms"), eq(payments.status, "invoiced"))),
      ),
    )
    .returning();
  if (p) {
    await audit(admin, "payment.check_received", `payment:${p.id}`, { orderId: p.orderId, amount: p.amount });
    await releaseIfPaid(p.orderId);
  }
  revalidatePath(`/admin/orders/${p?.orderId}`);
}

/** Back to the admin order page with what happened ("done"/"problem" lines at the top). */
function backToOrder(orderId: string, done: string[], problems: string[]): never {
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/billing");
  revalidatePath("/orders");
  const q = new URLSearchParams();
  done.forEach((d) => q.append("done", d));
  problems.forEach((p) => q.append("problem", p));
  redirect(`/admin/orders/${orderId}${q.size ? `?${q}` : ""}`);
}

/**
 * Admin order page → Billing: what the order still owes (per brand), when it's due, and
 * whether it's auto-debited. Super admins (payments.record): it changes what a dealer is charged.
 */
export async function updateInvoice(form: FormData) {
  const admin = await requireCapability("payments.record");
  const orderId = String(form.get("orderId") ?? "");
  if (!UUID.test(orderId)) return;
  const owed: Record<string, number> = {};
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("owed:")) continue;
    const raw = String(v).replace(/[$,\s]/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) backToOrder(orderId, [], [`Enter the amount owed as dollars and cents, e.g. 125.00.`]);
    owed[k.slice(5)] = cents(raw);
  }
  const due = String(form.get("dueDate") ?? "").trim();
  const dueDate = due ? formDate(due) : null;
  if (due && !dueDate) backToOrder(orderId, [], ["Enter a valid due date."]);
  const r = await changeInvoice(orderId, { owed, dueDate, paused: form.get("autoDebitPaused") === "on" });
  if (!r.ok) backToOrder(orderId, [], [r.error]);
  if (r.done.length) await audit(admin, "invoice.update", `order:${orderId}`, { done: r.done });
  backToOrder(orderId, r.done.length ? r.done : ["Nothing changed."], []);
}

/** Charge the dealer's saved payment method for what this order owes, now. */
export async function chargeInvoiceNow(form: FormData) {
  const admin = await requireCapability("payments.record");
  const orderId = String(form.get("orderId") ?? "");
  if (!UUID.test(orderId)) return;
  const { results } = await runAutoDebit({ orderId, by: admin.email });
  const r = results[0];
  await audit(admin, "invoice.charge_now", `order:${orderId}`, { charged: r?.charged, failed: r?.failed });
  if (!r) backToOrder(orderId, [], ["Nothing to charge: this order has no unpaid balance (or a payment is still clearing)."]);
  backToOrder(
    orderId,
    r.charged.map((c) => `Charged $${dollars(c.cents + c.fee)}${c.fee ? ` (incl. $${dollars(c.fee)} card fee)` : ""} to the saved payment method for ${storeName(c.store)}${c.transId ? ` (Authorize.net transaction ${c.transId})` : ""}.`),
    r.failed,
  );
}

/**
 * Cancel an order: void its payments in Authorize.net, cancel each brand's WooCommerce order
 * and mark it cancelled. Moves money, so super admins only. The result shows on the order page.
 */
export async function cancelOrder(form: FormData) {
  const admin = await requireCapability("orders.edit");
  const orderId = String(form.get("orderId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return;
  const r = await cancelPortalOrder(orderId, { alreadyRefunded: form.get("alreadyRefunded") === "on", by: admin.email });
  await audit(admin, "order.cancel", `order:${orderId}`, { ok: r.ok, done: r.done, problems: r.problems });
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/orders");
  const q = new URLSearchParams();
  r.done.forEach((d) => q.append("done", d));
  r.problems.forEach((p) => q.append("problem", p));
  redirect(`/admin/orders/${orderId}?${q}`);
}

/** Retry sending one brand's part of an order to WooCommerce (after a failure at checkout). */
export async function retryStoreOrder(form: FormData) {
  const admin = await requireCapability("orders.retry_store");
  const storeOrderId = Number(form.get("storeOrderId"));
  if (!Number.isSafeInteger(storeOrderId)) return;
  const [so] = await db().select().from(storeOrders).where(eq(storeOrders.id, storeOrderId));
  if (!so || so.wooOrderId || !isStoreKey(so.store) || !canManageBrand(admin, so.store)) return;
  const [order] = await db().select().from(orders).where(eq(orders.id, so.orderId));
  const [dealer] = await db().select().from(users).where(eq(users.id, order.userId));
  const lines = await db().select().from(orderLines).where(and(eq(orderLines.orderId, order.id), eq(orderLines.store, so.store)));
  try {
    const w = await createWooOrder({
      storeKey: so.store, user: dealer, address: order.shippingAddress, portalOrderId: order.id, portalOrderNumber: order.number,
      poNumber: order.poNumber, allowMultipleShipments: order.allowMultipleShipments, paid: order.status === "processing", paymentSummary: "See dealer portal",
      discountCode: order.discountCode ?? undefined,
      // Each line's share of any discount code, so the brand's order matches what was charged.
      lines: lines.map((l) => ({ productId: l.productId, variationId: l.variationId, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount })),
    });
    await db().update(storeOrders).set({ wooOrderId: w.id, wooStatus: w.status, error: null, updatedAt: new Date() }).where(eq(storeOrders.id, so.id));
  } catch (err) {
    await db().update(storeOrders).set({ error: err instanceof Error ? err.message : String(err) }).where(eq(storeOrders.id, so.id));
  }
  await audit(admin, "order.retry_store", `order:${order.id}`, { store: so.store });
  revalidatePath(`/admin/orders/${order.id}`);
}

export type SyncResult = { ok: boolean; message: string; seconds: number } | undefined;

/** Full sync of one store. Returns a summary for the button's status line. */
export async function runSync(_: SyncResult, form: FormData): Promise<SyncResult> {
  const admin = await requireAdmin();
  if (!can(admin, "stores.sync")) return { ok: false, message: "Your role can't run a store sync.", seconds: 0 };
  const store = String(form.get("store"));
  if (!isStoreKey(store)) return { ok: false, message: "Unknown store.", seconds: 0 };
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 1000);
  await audit(admin, "store.full_sync", `store:${store}`);
  try {
    const { products, rows } = await syncStore(store, { full: true });
    revalidatePath("/admin/settings/sync");
    return { ok: true, message: `Synced ${products} products (${rows} items incl. variations).`, seconds: seconds() };
  } catch (err) {
    // The error is also recorded in sync_state and shown on the card.
    revalidatePath("/admin/settings/sync");
    return { ok: false, message: `Sync failed: ${errorMessage(err)}`, seconds: seconds() };
  }
}

/** Re-send a failed email from the email log. Super admins only (the log covers every brand). */
export async function retryEmail(form: FormData) {
  const admin = await requireCapability("emails.view");
  const id = Number(form.get("id"));
  if (Number.isSafeInteger(id)) {
    await resendLoggedEmail(id);
    await audit(admin, "email.retry", `email:${id}`);
  }
  revalidatePath("/admin/settings/emails");
}
