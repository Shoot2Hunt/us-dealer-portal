/**
 * The brands this portal sells, one WooCommerce store and one Authorize.net account each.
 * This is the ONLY list of brands: the server (src/lib/woo/stores.ts), Sanity Studio's brand
 * pickers and the portal pages all read it. To run a portal for other brands (for example the
 * Salmon River Solutions portal), change this list, the env vars it names, and the Brands in
 * Studio. Everything else (per-brand checkout, payments, filters) follows from it.
 *
 * `key` must match the brand's Store key in Sanity. `envPrefix` names its env vars:
 * WOO_<PREFIX>_URL / _KEY / _SECRET / _WEBHOOK_SECRET and AUTHNET_<PREFIX>_API_LOGIN_ID /
 * _TRANSACTION_KEY / _CLIENT_KEY.
 *
 * Plain data with no imports, so it is safe in Studio and client components.
 */
export const BRANDS = [
  { key: "unknown-suppressors", name: "Unknown Suppressors", envPrefix: "UNKNOWN_SUPPRESSORS" },
] as const;

/** For Sanity `options.list`. */
export const BRAND_OPTIONS = BRANDS.map((b) => ({ title: b.name, value: b.key }));

/** True when the portal sells more than one brand: brand filters and pickers only show then. */
export const MULTI_BRAND = (BRANDS as readonly unknown[]).length > 1;
