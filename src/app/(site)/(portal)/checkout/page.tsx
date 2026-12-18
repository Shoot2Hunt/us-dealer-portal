import { requireUser } from "@/lib/auth/session";
import { getBrands } from "@/sanity/content";
import { getPaymentSettings } from "@/lib/portal-data";
import { acceptJsConfig } from "@/lib/authnet";
import { formatDue, getTermsStatus } from "@/lib/invoices";
import { storeName, STORES } from "@/lib/woo/stores";
import { CheckoutForm, type CheckoutTerms } from "./checkout-form";

export default async function CheckoutPage() {
  const user = await requireUser();
  const [settings, brands] = await Promise.all([getPaymentSettings(), getBrands()]);
  // Each brand is paid on its own. Card/ACH only for brands with their own Authorize.net
  // account (Admin → Payments); the others take mailed checks and invoicing.
  const acceptJs = acceptJsConfig();
  // Net terms (e.g. "Net 30") for dealers approved for them (Admin → Dealers), unless they're past due or at their limit.
  const t = await getTermsStatus(user, settings.enableTerms);
  const terms: CheckoutTerms = t.approved
    ? { days: t.days, dueLabel: formatDue(t.dueDate), available: t.available, reason: t.reason, creditAvailable: t.creditLimit === null ? null : Math.max(0, t.creditLimit - t.owed) }
    : null;
  const brandNames = Object.fromEntries(STORES.map((s) => [s.key, brands.find((b) => b.storeKey === s.key)?.name ?? storeName(s.key)]));
  return (
    <CheckoutForm
      settings={settings}
      terms={terms}
      preferred={user.preferredPaymentMethod}
      brandNames={brandNames}
      defaultAddress={user.shippingAddress ?? { firstName: user.name.split(" ")[0] ?? "", lastName: user.name.split(" ").slice(1).join(" "), company: user.company ?? "", address1: "", city: "", state: "", postcode: "", phone: user.phone ?? "" }}
      acceptJs={acceptJs}
    />
  );
}
