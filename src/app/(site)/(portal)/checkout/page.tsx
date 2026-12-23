import { requireUser } from "@/lib/auth/session";
import { getBrands } from "@/sanity/content";
import { getPaymentSettings } from "@/lib/portal-data";
import { acceptJsConfig } from "@/lib/authnet";
import { formatDue, getTermsStatus } from "@/lib/invoices";
import { storeName, STORES } from "@/lib/woo/stores";
import { CheckoutForm, type CheckoutTerms } from "./checkout-form";
import { billingAddressFor, shippingOnFile } from "@/lib/billing";
import { hasSignedNet30 } from "@/lib/payment-terms";
import { getSavedGroups } from "@/lib/saved-payments";

export default async function CheckoutPage() {
  const user = await requireUser();
  const [settings, brands, savedRows] = await Promise.all([getPaymentSettings(), getBrands(), getSavedGroups(user.id)]);
  // Each brand is paid on its own. Card/ACH only for brands with their own Authorize.net
  // account (Admin → Payments); the others take mailed checks and invoicing.
  const acceptJs = acceptJsConfig();
  // Net terms (e.g. "Net 30") for dealers approved for them (Admin → Dealers), unless they're past due or at their limit.
  const t = await getTermsStatus(user, settings.enableTerms);
  const terms: CheckoutTerms = t.approved
    ? {
        days: t.days, dueLabel: formatDue(t.dueDate), available: t.available, reason: t.reason, creditAvailable: t.creditLimit === null ? null : Math.max(0, t.creditLimit - t.owed),
        // Approved without signing the current agreement (e.g. terms set by an admin): signed at checkout.
        agreement: hasSignedNet30(user) ? null : { business: user.company ?? "", fflNumber: user.fflNumber },
      }
    : null;
  // The saved cards and bank accounts (Account → Payments), default first, with the brand accounts each can pay.
  const savedMethods = savedRows
    .filter((g) => g.method === "card" || g.method === "ach")
    .map((g) => ({ id: g.id, label: g.label, method: g.method as "card" | "ach", stores: g.stores, isDefault: g.isDefault }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const saved = shippingOnFile(user);
  const brandNames = Object.fromEntries(STORES.map((s) => [s.key, brands.find((b) => b.storeKey === s.key)?.name ?? storeName(s.key)]));
  return (
    <CheckoutForm
      settings={settings}
      terms={terms}
      preferred={user.preferredPaymentMethod}
      brandNames={brandNames}
      // Filled in from their profile: the saved shipping address, else the billing address, else name/business/phone.
      defaultAddress={
        saved ??
        billingAddressFor(user) ?? { firstName: user.name.split(" ")[0] ?? "", lastName: user.name.split(" ").slice(1).join(" "), company: user.company ?? "", address1: "", city: "", state: "", postcode: "", phone: user.phone ?? "" }
      }
      hasSavedAddress={saved !== null}
      acceptJs={acceptJs}
      savedMethods={savedMethods}
    />
  );
}
