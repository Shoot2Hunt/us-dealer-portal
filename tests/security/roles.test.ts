import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ADMIN_ROLES, CAPABILITIES, allBrands, can, canManageBrand, isAdminRole, isPendingDealer, type Capability, type Role } from "@/lib/auth/roles";

const ALL = Object.keys(CAPABILITIES) as Capability[];
const as = (role: string) => ({ role });

/** Only super admins may do these. If one moves to another role, that should be a deliberate change here too. */
const SUPER_ONLY: Capability[] = ["dealers.edit", "admins.manage", "users.reset_2fa", "orders.edit", "payments.record", "emails.view", "logs.view"];

describe("roles and capabilities", () => {
  it("dealers can only edit their own profile", () => {
    assert.deepEqual(ALL.filter((c) => can(as("dealer"), c)), ["profile.edit"]);
  });

  it("super admins can do everything", () => {
    for (const c of ALL) assert.ok(can(as("super_admin"), c), c);
  });

  it("sensitive capabilities belong to super admins only", () => {
    for (const role of ["dealer", "brand_admin", "admin"] satisfies Role[]) {
      for (const c of SUPER_ONLY) assert.equal(can(as(role), c), false, `${role} must not have ${c}`);
    }
  });

  it("brand admins can't approve orders, see payments, run syncs or change settings", () => {
    for (const c of ["orders.approve", "payments.view", "stores.sync", "settings.manage", "cache.purge", "tiers.manage", "dealers.email"] satisfies Capability[]) {
      assert.equal(can(as("brand_admin"), c), false, c);
    }
  });

  it("no user, an unknown role or a look-alike role gets nothing", () => {
    for (const user of [null, undefined, as(""), as("root"), as("Super_Admin"), as("super_admin "), as("__proto__"), as("constructor")]) {
      for (const c of ALL) assert.equal(can(user, c), false, `${JSON.stringify(user)} → ${c}`);
    }
  });

  it("isAdminRole only accepts real admin roles", () => {
    for (const r of ADMIN_ROLES) assert.ok(isAdminRole(r));
    for (const r of ["dealer", "", null, undefined, "ADMIN", "superadmin"]) assert.equal(isAdminRole(r), false, String(r));
  });

  it("brand admins are scoped to their own brand", () => {
    const brandAdmin = { role: "brand_admin", brandSlug: "alpha" };
    assert.ok(canManageBrand(brandAdmin, "alpha"));
    assert.equal(canManageBrand(brandAdmin, "beta"), false);
    assert.equal(allBrands(brandAdmin), false);
    assert.ok(canManageBrand({ role: "admin", brandSlug: null }, "beta"));
    // A dealer never manages a brand, even one that matches their own slug.
    assert.equal(canManageBrand({ role: "dealer", brandSlug: "alpha" }, "alpha"), false);
  });

  it("a dealer without an approver is pending; admins never are", () => {
    assert.ok(isPendingDealer({ role: "dealer", approvedBy: null }));
    assert.equal(isPendingDealer({ role: "dealer", approvedBy: "admin-1" }), false);
    assert.equal(isPendingDealer({ role: "admin", approvedBy: null }), false);
  });
});
