import type { User } from "@/lib/db";
import type { Address } from "@/lib/db/schema";
import { acceptJsConfig, onlineStores } from "@/lib/authnet";
import { getTermsStatus } from "@/lib/invoices";
import { getPaymentSettings } from "@/lib/portal-data";
import { addressSchema } from "@/lib/orders";
import { getSavedGroups, MAX_SAVED_METHODS } from "@/lib/saved-payments";
import { SavedMethod } from "./saved-method";

/**
 * The dealer's saved cards and bank accounts (the default one is auto-debited), with the form
 * to add one, and buttons to make one the default or remove it. Loads its own data, so it can sit on the Billing page and the account page alike.
 */
export async function SavedMethodPanel({ user }: { user: User }) {
  const settings = await getPaymentSettings();
  const [terms, saved] = await Promise.all([getTermsStatus(user, settings.enableTerms), getSavedGroups(user.id)]);
  const online = onlineStores().length > 0;
  const methods = [...(online && settings.enableCard ? (["card"] as const) : []), ...(online && settings.enableAch ? (["ach"] as const) : [])];
  const billing = addressSchema.safeParse(user.billingAddress);
  const shipping = addressSchema.safeParse(user.shippingAddress);
  const shippingAddress = shipping.success ? shipping.data : null;

  return (
    <SavedMethod
      saved={saved.map((g) => ({ id: g.id, label: g.label, method: g.method, isDefault: g.isDefault }))}
      max={MAX_SAVED_METHODS}
      methods={methods}
      acceptJs={acceptJsConfig()}
      cardFeePercent={settings.cardFeePercent}
      shippingAddress={shippingAddress}
      billingAddress={billing.success && !sameAddress(billing.data, shippingAddress) ? billing.data : null}
      autoDebit={terms.approved ? { termsDays: terms.days, daysAfterDue: settings.autoDebitDaysAfterDue, on: settings.autoDebitEnabled } : null}
    />
  );
}

/** Same street address (names and phone aside)? */
export function sameAddress(a: Address, b: Address | null) {
  if (!b) return false;
  const k = (x: Address) => [x.address1, x.address2 ?? "", x.city, x.state, x.postcode].map((v) => v.trim().toLowerCase()).join("|");
  return k(a) === k(b);
}
