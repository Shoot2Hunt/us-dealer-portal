import { getBrands, getFooterSettings } from "@/sanity/content";
import { getStore, isStoreKey, STORES } from "@/lib/woo/stores";
import { MULTI_BRAND } from "@/lib/brands";

/**
 * Built-in light-on-dark logos in /public/brands for the dark header. A "Logo for dark
 * backgrounds" uploaded on the brand in Sanity takes priority over these.
 */
const DARK_LOGOS: Record<string, string> = {
  "unknown-suppressors": "/brands/unknown-suppressors.png",
};

/** Brand site: the URL set in Sanity, else the store's WooCommerce URL. */
function brandWebsite(website: string | undefined, storeKey: string): string | null {
  if (website) return website;
  return isStoreKey(storeKey) ? getStore(storeKey).url || null : null;
}

/**
 * The brands' logos in the header navigation, each linking to the brand's own site
 * (Studio → Catalog → Brands → Website). Shown when Studio → Footer → "Show brand logos" is on;
 * its heading names the group for screen readers. Hidden on small screens to keep the menu usable.
 */
export async function BrandLogos({ className = "" }: { className?: string }) {
  // One brand: its logo is already the portal's own logo in the header, so don't repeat it.
  if (!MULTI_BRAND) return null;
  const [brands, f] = await Promise.all([getBrands(), getFooterSettings()]);
  if (!f.showBrands) return null;
  // No brands in Sanity (or Sanity unreachable): fall back to the built-in stores (src/lib/brands.ts).
  const sourced = brands.length
    ? brands
    : STORES.map((st) => ({ name: st.name, storeKey: st.key, active: true, logoUrl: undefined, footerLogoUrl: undefined, website: undefined }));
  const sites = sourced
    .filter((b) => b.active)
    .map((b) => ({ ...b, logo: b.footerLogoUrl ?? DARK_LOGOS[b.storeKey] ?? b.logoUrl, url: brandWebsite(b.website, b.storeKey) }));
  if (!sites.length) return null;

  return (
    <nav aria-label={f.brandsHeading || "Our brands"} className={`hidden items-center justify-center lg:flex ${className}`}>
      <ul className="flex items-center gap-3">
        {sites.map((b) => {
          const tile = (
            <span className="flex h-8 items-center rounded px-1.5 transition duration-200 group-hover:bg-white/10">
              {b.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={b.logo} alt={b.name} className="max-h-5 w-auto max-w-24 object-contain opacity-80 transition-opacity group-hover:opacity-100" />
              ) : (
                <span className="whitespace-nowrap font-display text-xs font-bold text-white/80 group-hover:text-white">{b.name}</span>
              )}
            </span>
          );
          return (
            <li key={b.storeKey}>
              {b.url ? (
                <a href={b.url} target="_blank" rel="noopener noreferrer" className="group block" title={`Visit ${b.name}`}>
                  {tile}
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ) : (
                <div className="group block">{tile}</div>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
