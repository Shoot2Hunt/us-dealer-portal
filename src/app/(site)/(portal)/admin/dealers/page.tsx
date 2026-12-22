import Link from "next/link";
import { and, asc, count, eq } from "drizzle-orm";
import { accessRequests, db, users, type User } from "@/lib/db";
import { dealerDeleteBlockers } from "@/lib/dealer-delete";
import { requireCapability } from "@/lib/auth/session";
import { ADMIN_ROLES, CAPABILITIES, can, isPendingDealer, ROLE_INFO, roleLabel, type AdminRole, type Capability } from "@/lib/auth/roles";
import { STORES, storeName } from "@/lib/woo/stores";
import { docsForUsers } from "@/lib/license-docs";
import { getTiers, getTierStatuses, tierForSpend, type TierStatus } from "@/lib/tiers";
import { MANAGE_URL } from "@/sanity/members";
import { LicenseDocPreview } from "@/components/license-doc-preview";
import { ConfirmButton } from "@/components/confirm-button";
import { Toast } from "@/components/toast";
import { DealerList, type DealerFlag, type DealerItem } from "./dealer-list";
import { AddDealerForm } from "./add-dealer-form";
import { AdminList } from "./admin-list";
import { RequestsList } from "../requests/requests-list";
import { TiersPanel } from "../tiers/tiers-panel";
import { ADMIN_COLUMNS } from "./admin-columns";
import { approveNet30, changeUserEmail, createAdmin, declineNet30, deleteDealer, resendSetupLink, resetTwoFactor, setDealerStatus, updateAdmin, updateDealer } from "../actions";
import { AUTO_DEBIT_METHODS, debitDaysAfterShip, hasSignedNet30, isAutoDebitMethod, NET30_DAYS } from "@/lib/payment-terms";

export default async function DealersPage({ searchParams }: PageProps<"/admin/dealers">) {
  const [admin, sp] = await Promise.all([requireCapability("dealers.view"), searchParams]);
  const canEdit = can(admin, "dealers.edit");
  const canReset2fa = can(admin, "users.reset_2fa");
  const manageAdmins = can(admin, "admins.manage");
  const notice = typeof sp.notice === "string" ? sp.notice : null;
  const error = typeof sp.error === "string" ? sp.error : null;
  // Dealer actions pop up a message; admin actions show theirs at the top of the Admins tab.
  const atDealers = sp.at === "dealers";
  const canRequests = can(admin, "requests.manage");
  const canTiers = can(admin, "tiers.manage");
  const tab = sp.tab === "admins" ? "admins" : sp.tab === "requests" && canRequests ? "requests" : sp.tab === "tiers" && canTiers ? "tiers" : "dealers";
  const messages = (
    <>
      {notice && <p role="status" className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{notice}</p>}
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </>
  );
  const all = await db().select().from(users).orderBy(asc(users.company), asc(users.name));
  const dealers = all.filter((u) => u.role === "dealer");
  const admins = all.filter((u) => u.role !== "dealer");
  // Pending access requests (brand admins: their brand's only), for the tab's badge.
  const [waiting] = canRequests
    ? await db()
        .select({ n: count() })
        .from(accessRequests)
        .where(and(eq(accessRequests.status, "pending"), admin.role === "brand_admin" ? eq(accessRequests.brandSlug, admin.brandSlug ?? "__none__") : undefined))
    : [];
  const tabs = (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Dealers &amp; admins</h1>
      <nav className="flex gap-1 border-b border-line" aria-label="Dealers and admins">
        <TabLink href="/admin/dealers?tab=admins" active={tab === "admins"} label="Admins" count={admins.length} />
        <TabLink href="/admin/dealers?tab=dealers" active={tab === "dealers"} label="Dealers" count={dealers.length} />
        {canRequests && <TabLink href="/admin/dealers?tab=requests" active={tab === "requests"} label="Access requests" count={waiting?.n ?? 0} alert />}
        {canTiers && <TabLink href="/admin/dealers?tab=tiers" active={tab === "tiers"} label="Dealer tiers" />}
      </nav>
    </>
  );
  if (tab === "tiers") {
    return (
      <div className="space-y-6">
        {tabs}
        <TiersPanel />
      </div>
    );
  }
  if (tab === "requests") {
    const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
    return (
      <div className="space-y-6">
        {tabs}
        <RequestsList admin={admin} done={first(sp.done)} problem={first(sp.problem)} />
      </div>
    );
  }
  const dealerIds = dealers.map((d) => d.id);
  const [docs, tiers, deleteBlockers, tierList] = await Promise.all([docsForUsers(dealerIds), getTierStatuses(dealerIds), dealerDeleteBlockers(dealerIds), getTiers()]);
  // The editing form inside a dealer card (company and contact are in the card header).
  const dealerForm = (d: User) => (
    <form action={updateDealer} className="grid gap-3 text-sm md:grid-cols-[1.4fr_1fr_1fr_auto]">
      <input type="hidden" name="id" value={d.id} />
      <div>
        {canEdit && <EmailChange name={d.name} />}
        <p className="text-muted">
          FFL {d.fflNumber ?? "—"}{!d.passwordHash && " · hasn't set a password yet"}
          {d.totpEnabledAt && <span className="badge ml-1.5 bg-green-100 text-green-800">2FA on</span>}
        </p>
        <TierLine status={tiers.get(d.id)!} />
        <p className="text-muted">
          Payment on file: {isAutoDebitMethod(d.autoDebitMethod) ? AUTO_DEBIT_METHODS[d.autoDebitMethod] : "not given"}
          {d.paymentTermsDays !== null && ` · Net ${d.paymentTermsDays} (auto-debit ${debitDaysAfterShip(d.paymentTermsDays)} days after each ship date)`}
        </p>
        {d.net30RequestedAt && d.paymentTermsDays === null && (
          <div className="mt-1 space-y-2 rounded-md bg-sky-50 px-2 py-1.5 text-sky-900">
            <p>
              <span className="badge mr-1.5 bg-sky-100 text-sky-800">Net {NET30_DAYS} requested</span>
              Signed by {d.net30SignedName}{d.net30SignerTitle ? `, ${d.net30SignerTitle},` : ""} on {d.net30RequestedAt.toLocaleDateString()}.
            </p>
            {canEdit ? (
              <div className="flex flex-wrap items-center gap-2">
                <ConfirmButton
                  formAction={approveNet30}
                  formNoValidate
                  className="btn-accent inline-flex items-center gap-1 text-sm"
                  confirm={{
                    title: `Approve Net ${NET30_DAYS} for ${d.company ?? d.name}?`,
                    body: `They can choose Net ${NET30_DAYS} at checkout, auto-debited ${debitDaysAfterShip(NET30_DAYS)} days after each ship date. Any credit limit typed in this dealer's form is applied too. We'll email them.`,
                    confirmLabel: "Approve",
                    icon: "icon-[lucide--circle-check]",
                  }}
                >
                  <span className="icon-[lucide--circle-check] h-4 w-4" aria-hidden="true" /> Approve Net {NET30_DAYS}
                </ConfirmButton>
                <ConfirmButton
                  formAction={declineNet30}
                  formNoValidate
                  className="btn-ghost inline-flex items-center gap-1 text-sm text-red-700"
                  confirm={{
                    title: `Decline ${d.company ?? d.name}'s Net ${NET30_DAYS} request?`,
                    body: "They stay on auto-debit on each ship date. We'll email them that it wasn't approved.",
                    confirmLabel: "Decline",
                    tone: "danger",
                    icon: "icon-[lucide--circle-x]",
                  }}
                >
                  <span className="icon-[lucide--circle-x] h-4 w-4" aria-hidden="true" /> Decline
                </ConfirmButton>
                <span className="text-xs">Set a credit limit in the form first if you want one.</span>
              </div>
            ) : (
              <p className="text-xs">A super admin can approve or decline it.</p>
            )}
          </div>
        )}
        {d.paymentTermsDays !== null && (
          <p className="text-muted">
            {hasSignedNet30(d)
              ? `Net ${NET30_DAYS} agreement signed by ${d.net30SignedName}${d.net30SignerTitle ? `, ${d.net30SignerTitle}` : ""}${d.net30SignedAt ? ` on ${d.net30SignedAt.toLocaleDateString()}` : ""}.`
              : `Hasn't signed the current Net ${NET30_DAYS} agreement yet: they'll be asked to at checkout before ordering on terms.`}
          </p>
        )}
        <div className="mt-2">
          <LicenseDocPreview compact docs={docs.filter((doc) => doc.userId === d.id)} />
        </div>
      </div>
      {/* Licence, brand access and suspension are super-admin decisions (segregation of duties). */}
      <fieldset disabled={!canEdit} className="contents" title={canEdit ? undefined : "Only super admins can change these"}>
      <div className="space-y-2">
        <label className="block" title="Automatic follows their paid spend. Pick a tier to keep them in it whatever they spend.">
          Tier
          <select name="tierOverride" defaultValue={tiers.get(d.id)?.manual ? (d.tierOverride ?? "") : ""} className="input mt-1">
            <option value="">Automatic ({tierForSpend(tiers.get(d.id)?.spend ?? 0, tierList).tier?.name ?? "no tier"})</option>
            {tierList.map((t) => (
              <option key={t.id} value={t.id}>{t.name} · {t.percentOff ? `${t.percentOff}% off` : "standard"}</option>
            ))}
          </select>
        </label>
        <label className="block">FFL expires <input type="date" name="fflExpires" defaultValue={d.fflExpires ?? ""} className="input mt-1" /></label>
        <label className="flex items-center gap-2"><input type="checkbox" name="sotVerified" defaultChecked={d.sotVerified} /> SOT verified</label>
        <label className="block">SOT expires <input type="date" name="sotExpires" defaultValue={d.sotExpires ?? ""} className="input mt-1" /></label>
        <div className="grid grid-cols-2 gap-2 border-t border-line pt-2">
          <label className="block" title="Lets the dealer choose Net terms at checkout. Blank = no terms.">
            Net terms (days)
            <input type="number" name="paymentTermsDays" min={1} max={180} step={1} placeholder="None" defaultValue={d.paymentTermsDays ?? ""} className="input mt-1" />
          </label>
          <label className="block" title="Most they can owe on invoices at once. Blank = no limit.">
            Credit limit ($)
            <input name="creditLimit" inputMode="decimal" placeholder="No limit" defaultValue={d.creditLimit ?? ""} className="input mt-1" />
          </label>
        </div>
      </div>
      {STORES.length > 1 && (
        <div className="space-y-1">
          <p className="font-medium">Brands (none checked = all)</p>
          {STORES.map((s) => (
            <label key={s.key} className="flex items-center gap-2">
              <input type="checkbox" name="allowedBrands" value={s.key} defaultChecked={d.allowedBrands?.includes(s.key)} /> {s.name}
            </label>
          ))}
        </div>
      )}
      </fieldset>
      <div className="flex flex-col gap-2">
        <select name="status" defaultValue={d.status} className="input" disabled={!canEdit}>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        {canEdit ? <button className="btn">Save</button> : <p className="text-xs text-muted">Only super admins can change licences, brands or status.</p>}
        <button formAction={resendSetupLink} formNoValidate className="btn-ghost whitespace-nowrap">Send password link</button>
        {canReset2fa && d.totpEnabledAt && (
          <button formAction={resetTwoFactor} formNoValidate className="btn-ghost text-red-700" title="Turns off two-step verification and signs them out. Use when they've lost their phone and recovery codes.">
            Reset 2FA
          </button>
        )}
      </div>
    </form>
  );
  const soon = licenceWarnDate();
  return (
    <div className="space-y-6">
      {tabs}
      {atDealers && (notice || error) && <Toast key={crypto.randomUUID()} message={(notice ?? error)!} ok={Boolean(notice)} />}

      {tab === "dealers" && (
      <section id="dealers" className="scroll-mt-24 space-y-3">
        {canEdit && <AddDealerForm tiers={tierList.map((t) => ({ id: t.id, name: t.name, percentOff: t.percentOff }))} />}
        {!dealers.length && <p className="text-muted">No dealers yet.</p>}
        {dealers.length > 0 && (
          <DealerList
            tiers={tierList.map((t) => t.name)}
            items={dealers.map((d): DealerItem => {
              const flags = dealerFlags(d, soon);
              const tier = tiers.get(d.id)!;
              return {
                id: d.id,
                search: [d.company, d.name, d.email, d.fflNumber].filter(Boolean).join(" ").toLowerCase(),
                flags,
                tier: tier.tier?.name ?? "",
                summary: <DealerSummary dealer={d} flags={flags} tier={tier} />,
                actions: <DealerActions dealer={d} canEdit={canEdit} deleteBlocked={deleteBlockers.get(d.id)} />,
                body: dealerForm(d),
              };
            })}
          />
        )}
      </section>

      )}

      {tab === "admins" && (
      <section id="admins" className="scroll-mt-24 space-y-5">
        {!atDealers && messages}

        <AdminList
          brands={STORES.map((s) => ({ key: s.key, name: s.name }))}
          addForm={
            manageAdmins ? (
              <form action={createAdmin} className="card grid gap-3 text-sm md:grid-cols-[1fr_1.2fr_1fr_1fr_auto] md:items-end">
                <p className="font-medium md:col-span-5">Add an admin</p>
                <label className="block">Name<span className="text-red-600" aria-hidden="true"> *</span> <input name="name" className="input mt-1" required minLength={2} /></label>
                <label className="block">Email<span className="text-red-600" aria-hidden="true"> *</span> <input name="email" type="email" className="input mt-1" required /></label>
                <RoleSelect />
                <BrandSelect />
                <button className="btn-accent">Add admin</button>
                <p className="text-xs text-muted md:col-span-5">
                  They get an email to set their password. Roles that can edit content are also invited to Sanity Studio, which has its own
                  sign-in ({" "}<a href={MANAGE_URL} target="_blank" rel="noreferrer" className="underline">Studio members</a>).
                </p>
              </form>
            ) : undefined
          }
          items={[...admins]
            // Most powerful first, then by name.
            .sort((x, y) => ADMIN_ROLES.indexOf(x.role as AdminRole) - ADMIN_ROLES.indexOf(y.role as AdminRole) || x.name.localeCompare(y.name))
            .map((a) => ({
              id: a.id,
              search: [a.name, a.email, roleLabel(a.role)].join(" ").toLowerCase(),
              role: a.role,
              brandSlug: a.brandSlug,
              status: a.status,
              row: <AdminRow user={a} self={a.id === admin.id} canManage={manageAdmins} canReset2fa={canReset2fa} />,
            }))}
        />

        {admin.role === "super_admin" && <RolesTable />}
      </section>
      )}
    </div>
  );
}

/** `alert`: the count is things waiting (pending requests), shown as a badge when there are any. */
function TabLink({ href, active, label, count, alert = false }: { href: string; active: boolean; label: string; count?: number; alert?: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${active ? "border-accent text-accent" : "border-transparent text-muted hover:text-current"}`}
    >
      {label}{" "}
      {count === undefined ? null : alert ? (
        count > 0 && <span className="rounded-full bg-accent px-1.5 text-xs font-semibold text-white">{count}</span>
      ) : (
        <span className="text-xs font-normal text-muted">({count})</span>
      )}
    </Link>
  );
}

/** Warn about an FFL or SOT this many days before it expires. */
const LICENCE_WARN_DAYS = 30;

/** Licences expiring on or before this date (YYYY-MM-DD) get flagged. */
function licenceWarnDate() {
  return new Date(Date.now() + LICENCE_WARN_DAYS * 86_400_000).toISOString().slice(0, 10);
}

/** What the Dealers filter can pick a dealer out by. Dates are YYYY-MM-DD strings, so they compare as text. */
function dealerFlags(d: User, soon: string): DealerFlag[] {
  const flags: DealerFlag[] = [];
  const expiring = (date: string | null) => date !== null && date <= soon;
  const pending = isPendingDealer(d);
  const netRequested = Boolean(d.net30RequestedAt) && d.paymentTermsDays === null;
  const licence = expiring(d.fflExpires) || (d.sotVerified && expiring(d.sotExpires));
  if (pending || netRequested || licence) flags.push("attention");
  if (pending) flags.push("pending");
  if (netRequested) flags.push("net-requested");
  if (d.paymentTermsDays !== null) flags.push("on-terms");
  if (licence) flags.push("licence");
  if (d.status === "suspended") flags.push("suspended");
  if (!d.passwordHash) flags.push("no-password");
  return flags;
}

const actionBtn = "inline-flex h-8 w-8 items-center justify-center rounded-md text-muted transition hover:bg-surface hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted";

/** Quick actions at the right of a dealer's header (each its own small form). */
function DealerActions({ dealer: d, canEdit, deleteBlocked }: { dealer: User; canEdit: boolean; deleteBlocked?: string }) {
  const label = d.company ?? d.name;
  const suspended = d.status === "suspended";
  return (
    <>
      <a href={`mailto:${d.email}`} className={actionBtn} title={`Email ${d.email}`} aria-label={`Email ${label}`}>
        <span className="icon-[lucide--mail] h-4 w-4" aria-hidden="true" />
      </a>
      <form action={resendSetupLink}>
        <input type="hidden" name="id" value={d.id} />
        <button className={actionBtn} title="Send a new password link" aria-label={`Send ${label} a password link`}>
          <span className="icon-[lucide--key-round] h-4 w-4" aria-hidden="true" />
        </button>
      </form>
      {canEdit && (
        <form action={setDealerStatus}>
          <input type="hidden" name="id" value={d.id} />
          <input type="hidden" name="status" value={suspended ? "active" : "suspended"} />
          <ConfirmButton
            className={actionBtn}
            title={suspended ? "Reactivate" : "Suspend (signs them out; they can't sign in or order)"}
            aria-label={`${suspended ? "Reactivate" : "Suspend"} ${label}`}
            confirm={
              suspended
                ? { title: `Reactivate ${label}?`, body: "They can sign in and order again.", confirmLabel: "Reactivate", icon: "icon-[lucide--circle-check]" }
                : { title: `Suspend ${label}?`, body: "They're signed out and can't sign in or order until reactivated.", confirmLabel: "Suspend", tone: "danger", icon: "icon-[lucide--ban]" }
            }
          >
            <span className={`${suspended ? "icon-[lucide--circle-check]" : "icon-[lucide--ban]"} h-4 w-4`} aria-hidden="true" />
          </ConfirmButton>
        </form>
      )}
      {canEdit && (
        <form action={deleteDealer}>
          <input type="hidden" name="id" value={d.id} />
          <ConfirmButton
            className={`${actionBtn} hover:bg-red-50 hover:text-red-700`}
            disabled={Boolean(deleteBlocked)}
            title={deleteBlocked ?? "Delete dealer (and any cancelled orders)"}
            aria-label={`Delete ${label}`}
            confirm={{
              title: `Delete ${label}?`,
              body: (
                <>
                  <p>{d.email}</p>
                  <p>Their account and any cancelled orders are removed for good. This can&apos;t be undone.</p>
                </>
              ),
              confirmLabel: "Delete dealer",
              tone: "danger",
              icon: "icon-[lucide--trash-2]",
            }}
          >
            <span className="icon-[lucide--trash-2] h-4 w-4" aria-hidden="true" />
          </ConfirmButton>
        </form>
      )}
    </>
  );
}

/** The one-line header of a dealer card, visible even when it's collapsed. */
function DealerSummary({ dealer: d, flags, tier }: { dealer: User; flags: DealerFlag[]; tier: TierStatus }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-semibold">{d.company ?? d.name}</span>
      <span className="flex flex-wrap gap-1.5">
        {flags.includes("pending") && <span className="badge bg-violet-100 text-violet-800" title="Signed up and can order; approve their request or their first order">Pending approval</span>}
        {flags.includes("net-requested") && <span className="badge bg-sky-100 text-sky-800">Net {NET30_DAYS} requested</span>}
        {flags.includes("licence") && <span className="badge bg-amber-50 text-amber-800">Licence expiring</span>}
        {flags.includes("suspended") && <span className="badge bg-panel text-muted">Suspended</span>}
        {tier.tier?.percentOff ? <span className="badge bg-accent/10 text-accent">{tier.tier.name}</span> : null}
      </span>
      <span className="w-full text-muted">{d.name} · {d.email}</span>
    </span>
  );
}

function RoleSelect({ value = "admin", compact = false }: { value?: string; compact?: boolean }) {
  return (
    <label className="block">
      <span className={compact ? "md:sr-only" : undefined}>Role</span>
      <span className="relative mt-1 block">
        <span className="icon-[lucide--shield] pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <select name="role" className="input pl-9" defaultValue={value}>
          {ADMIN_ROLES.map((r) => <option key={r} value={r} title={ROLE_INFO[r].description}>{ROLE_INFO[r].label}</option>)}
        </select>
      </span>
    </label>
  );
}

function BrandSelect({ value, compact = false }: { value?: string | null; compact?: boolean }) {
  return (
    <label className="block" title="Only used for brand admins">
      <span className={compact ? "md:sr-only" : undefined}>Brand {!compact && <span className="text-xs text-muted">(brand admins)</span>}</span>
      <span className="relative mt-1 block">
        <span className="icon-[lucide--tag] pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <select name="brandSlug" className="input pl-9" defaultValue={value ?? STORES[0]?.key}>
          {STORES.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
        </select>
      </span>
    </label>
  );
}

/** Active / Suspended for an admin row, saved with Save. Suspending signs them out at once. */
function StatusSelect({ value }: { value: string }) {
  const active = value === "active";
  return (
    <label className="block" title="Suspended admins can't sign in. Saving a suspension signs them out straight away.">
      <span className="md:sr-only">Status</span>
      <span className="relative mt-1 block">
        <span className={`pointer-events-none absolute top-1/2 left-3 h-2 w-2 -translate-y-1/2 rounded-full ${active ? "bg-green-600" : "bg-muted"}`} aria-hidden="true" />
        <select name="status" defaultValue={value} className={`input pl-7 ${active ? "text-green-800" : "text-muted"}`}>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </span>
    </label>
  );
}

function StatusPill({ status }: { status: string }) {
  const active = status === "active";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${active ? "bg-green-100 text-green-800" : "bg-panel text-muted"}`}>
      <span className={`h-2 w-2 rounded-full ${active ? "bg-green-600" : "bg-current"}`} aria-hidden="true" />
      {active ? "Active" : "Suspended"}
    </span>
  );
}

/**
 * One admin as a table row (AdminList). Those who manage admins get the form: role and brand,
 * status, then Save and a ⋯ menu with Send password link, Reset 2FA and Remove admin.
 * Everyone else sees it read-only.
 */
function AdminRow({ user: a, self, canManage, canReset2fa }: { user: User; self: boolean; canManage: boolean; canReset2fa: boolean }) {
  const who = (
    <div className="flex min-w-0 items-start gap-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {a.name}
          {self && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent">You</span>}
        </p>
        <p className="flex items-center gap-1.5 truncate text-muted">
          <span className="icon-[lucide--mail] h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{a.email}</span>
        </p>
        {canManage && !self && <EmailChange name={a.name} studio />}
        {(a.totpEnabledAt || !a.passwordHash) && (
          <p className="mt-1.5 flex flex-wrap gap-1.5">
            {a.totpEnabledAt && (
              <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                <span className="icon-[lucide--shield-check] h-3.5 w-3.5" aria-hidden="true" /> 2FA on
              </span>
            )}
            {!a.passwordHash && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 whitespace-nowrap">Invite sent · no password yet</span>}
          </p>
        )}
      </div>
    </div>
  );
  const cols = `grid gap-4 md:items-start ${ADMIN_COLUMNS}`;

  if (!canManage) {
    return (
      <div className={cols}>
        {who}
        <p className="md:pt-2.5">{roleLabel(a.role)}</p>
        <p className="md:pt-2.5">{a.role === "brand_admin" ? storeName(a.brandSlug ?? "") : "All brands"}</p>
        <div className="md:pt-2"><StatusPill status={a.status} /></div>
        <span className="hidden w-10 md:block" />
      </div>
    );
  }

  return (
    <form action={updateAdmin}>
      <input type="hidden" name="id" value={a.id} />
      <div className={cols}>
        {who}
        <fieldset disabled={self} className="contents" title={self ? "Ask another super admin to change your own role" : undefined}>
          <RoleSelect value={a.role} compact />
          <BrandSelect value={a.brandSlug} compact />
          <StatusSelect value={a.status} />
        </fieldset>
        <div className="flex flex-wrap items-center gap-2 md:flex-nowrap md:pt-1">
        {/* Your own row: Save stays greyed out (your role is changed by another super admin). */}
        <button className="btn-accent" disabled={self} title={self ? "Ask another super admin to change your own role" : undefined}>
          <span className="icon-[lucide--check] h-4 w-4" aria-hidden="true" /> Save
        </button>
        <details className="relative">
          <summary className="btn-ghost h-10 w-10 cursor-pointer list-none p-0 [&::-webkit-details-marker]:hidden" title="More actions">
            <span className="icon-[lucide--ellipsis] h-5 w-5" aria-hidden="true" />
            <span className="sr-only">More actions for {a.name}</span>
          </summary>
          <div className="absolute right-0 z-20 mt-1 w-52 rounded-lg border border-line bg-surface p-1 shadow-lg">
            <button formAction={resendSetupLink} formNoValidate className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-panel">
              <span className="icon-[lucide--mail] h-4 w-4" aria-hidden="true" /> Send password link
            </button>
            {!self && canReset2fa && a.totpEnabledAt && (
              <button formAction={resetTwoFactor} formNoValidate className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-panel" title="Turns off two-step verification and signs them out. Use when they have lost their phone and recovery codes.">
                <span className="icon-[lucide--refresh-cw] h-4 w-4" aria-hidden="true" /> Reset 2FA
              </button>
            )}
            {!self && (
              <>
                <div className="my-1 border-t border-line" />
                <ConfirmButton
                  name="intent"
                  value="remove"
                  formNoValidate
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-panel text-red-700 hover:bg-red-50"
                  title="Deletes their account, signs them out everywhere and removes their Sanity Studio access"
                  confirm={{
                    title: `Remove ${a.name}?`,
                    body: (
                      <>
                        <p>{a.email}</p>
                        <p>Their account is deleted and they lose portal and Sanity Studio access straight away.</p>
                      </>
                    ),
                    confirmLabel: "Remove admin",
                    tone: "danger",
                    icon: "icon-[lucide--user-x]",
                  }}
                >
                  <span className="icon-[lucide--trash-2] h-4 w-4" aria-hidden="true" /> Remove admin
                </ConfirmButton>
              </>
            )}
          </div>
        </details>
        </div>
      </div>
    </form>
  );
}

/**
 * "Change email" inside an account's form: the button posts the whole form to changeUserEmail,
 * which only reads id and email. Both addresses are told about the change.
 */
function EmailChange({ name, studio = false }: { name: string; studio?: boolean }) {
  return (
    <details className="mt-1 text-sm">
      <summary className="w-fit cursor-pointer text-accent hover:underline">Change email</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <input type="email" name="email" maxLength={200} autoComplete="off" placeholder="new@example.com" aria-label={`New email for ${name}`} className="input max-w-64" />
        <ConfirmButton
          formAction={changeUserEmail}
          formNoValidate
          className="btn-ghost"
          confirm={{
            title: `Change ${name}'s sign-in email?`,
            body: `We'll email the old and the new address.${studio ? " Their Sanity Studio access moves to the new address." : ""}`,
            confirmLabel: "Change email",
            icon: "icon-[lucide--mail]",
          }}
        >
          Save email
        </ConfirmButton>
      </div>
    </details>
  );
}

/** What each role may do, straight from src/lib/auth/roles.ts so it can't drift from the checks. */
function RolesTable() {
  const caps = Object.entries(CAPABILITIES) as [Capability, string][];
  return (
    <details className="card text-sm">
      <summary className="cursor-pointer font-medium">What each role can do</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-line">
              <th className="py-1.5 pr-4 font-medium">Can…</th>
              {ADMIN_ROLES.map((r) => <th key={r} className="px-2 py-1.5 text-center font-medium" title={ROLE_INFO[r].description}>{ROLE_INFO[r].label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {caps.map(([cap, label]) => (
              <tr key={cap}>
                <td className="py-1.5 pr-4">{label}</td>
                {ADMIN_ROLES.map((r) => (
                  <td key={r} className="px-2 py-1.5 text-center">
                    {can({ role: r }, cap) ? <span className="icon-[lucide--check] h-4 w-4 text-green-700" aria-label="Yes" /> : <span className="text-muted" aria-label="No">–</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">Brand admins only see access requests, dealers&apos; orders and catalog for their own brand.</p>
      </div>
    </details>
  );
}

const usd0 = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Volume tier: automatic from paid spend in the last 12 months, or set by an admin (src/lib/tiers.ts). */
function TierLine({ status }: { status: TierStatus }) {
  return (
    <p className="mt-1 flex flex-wrap items-center gap-1.5">
      <span className={`badge ${status.tier?.percentOff ? "bg-accent/10 text-accent" : "bg-panel text-muted"}`}>
        {status.tier?.percentOff ? `${status.tier.name} · ${status.tier.percentOff}% off` : `${status.tier?.name ?? "No tier"} · standard`}
      </span>
      {status.manual && <span className="badge bg-panel text-muted" title="Set by an admin; doesn't change with spend">Set manually</span>}
      <span className="text-xs text-muted">
        {usd0(status.spend)} paid, last 12 mo{status.next && ` · ${usd0(status.toNext)} to ${status.next.name}`}
      </span>
    </p>
  );
}
