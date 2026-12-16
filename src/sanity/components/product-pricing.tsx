"use client";

import { useEffect, useState } from "react";
import { Box, Button, Card, Flex, Spinner, Stack, Text, TextInput } from "@sanity/ui";
import type { AdminProduct } from "@/app/api/admin/products/route";
import type { Values } from "../../lib/admin-data/defs";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

async function fetchProducts(params: Record<string, string>): Promise<AdminProduct[] | "signin"> {
  try {
    const res = await fetch(`/api/admin/products?${new URLSearchParams(params)}`, { credentials: "same-origin", cache: "no-store" });
    if (res.status === 401 || res.status === 403) return "signin";
    if (!res.ok) return [];
    return ((await res.json()) as { products: AdminProduct[] }).products;
  } catch {
    return [];
  }
}

/** The synced product a product setting points at: by WooCommerce ids, or (older settings) by SKU. */
function productQuery(v: Values): Record<string, string> | null {
  const store = typeof v.store === "string" ? v.store : null;
  if (!store) return null;
  if (typeof v.productId === "number") return { store, productId: String(v.productId), variationId: String(v.variationId ?? 0) };
  return typeof v.sku === "string" && v.sku ? { store, sku: v.sku } : null;
}

function useLinkedProduct(v: Values): AdminProduct | null | "signin" | "loading" | "none" {
  const query = productQuery(v);
  const key = query ? JSON.stringify(query) : "";
  const [product, setProduct] = useState<AdminProduct | null | "signin" | "loading">("loading");
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show a spinner while the linked product loads
    setProduct("loading");
    void fetchProducts(JSON.parse(key) as Record<string, string>).then((r) => {
      if (!cancelled) setProduct(r === "signin" ? "signin" : (r[0] ?? null));
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return key ? product : "none";
}

/** Whether the optional sale dates haven't started yet, or have already passed. */
function saleWindow(starts?: unknown, ends?: unknown) {
  const now = Date.now();
  return {
    scheduled: typeof starts === "string" && Date.parse(starts) > now,
    ended: typeof ends === "string" && Date.parse(ends) <= now,
  };
}

const SignInHint = () => (
  <Card padding={3} radius={2} tone="caution" border>
    <Text size={1}>
      Sign in to the portal as an admin in this browser to search products and preview prices.{" "}
      <a href="/login?next=/studio" target="_blank" rel="noreferrer">Sign in</a>
    </Text>
  </Card>
);

/**
 * Which product the settings are for, with a finder: search the synced catalog by name or
 * SKU and click a result to link it (brand, WooCommerce ids, SKU and name are filled in).
 */
export function ProductPicker({ values, onChange, error }: { values: Values; onChange: (patch: Values) => void; error?: string }) {
  const linked = useLinkedProduct(values);
  const [changing, setChanging] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AdminProduct[] | "signin" | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (query.trim().length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      const r = await fetchProducts({ q: query.trim() });
      if (!cancelled) {
        setResults(r);
        setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  function pick(p: AdminProduct) {
    // Linked by WooCommerce ids (unique, always present). The SKU is kept when there is one.
    onChange({ store: p.store, productId: p.productId, variationId: p.variationId, sku: p.sku ?? null, label: p.name });
    setQuery("");
    setResults(null);
    setChanging(false);
  }

  const shown = query.trim().length >= 2 ? results : null;
  const finder = (
    <Stack gap={2}>
      <TextInput
        fontSize={1}
        placeholder="Find a product by name or SKU…"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        suffix={loading ? <Box padding={2}><Spinner muted /></Box> : undefined}
      />
      {shown === "signin" && <SignInHint />}
      {Array.isArray(shown) && (
        <Card radius={2} border>
          {shown.length === 0 ? (
            <Box padding={3}><Text size={1} muted>No products match.</Text></Box>
          ) : (
            <Stack>
              {shown.map((p) => (
                <Card key={`${p.store}:${p.productId}:${p.variationId}`} as="button" type="button" padding={2} onClick={() => pick(p)} style={{ textAlign: "left", cursor: "pointer", width: "100%" }}>
                  <ProductLine p={p} />
                </Card>
              ))}
            </Stack>
          )}
        </Card>
      )}
    </Stack>
  );

  return (
    <Stack gap={2}>
      <Text size={1} weight="semibold">Product</Text>
      {linked === "none" ? (
        finder
      ) : (
        <Card padding={2} radius={2} border tone={error ? "critical" : "default"}>
          <Flex gap={2} align="center">
            <Box flex={1}>
              {linked === "loading" ? (
                <Spinner muted />
              ) : linked === "signin" ? (
                <Text size={1}>{String(values.label || values.sku || `Product #${values.productId}`)}</Text>
              ) : linked === null ? (
                <Text size={1} muted>{String(values.label || values.sku || "This product")} isn&apos;t in the synced catalog (it may have been removed from the store).</Text>
              ) : (
                <ProductLine p={linked} />
              )}
            </Box>
            <Button type="button" mode="ghost" fontSize={1} text={changing ? "Cancel" : "Change"} onClick={() => setChanging((c) => !c)} />
          </Flex>
        </Card>
      )}
      {linked !== "none" && changing && finder}
      {linked === "signin" && <SignInHint />}
      {error && <Text size={1} style={{ color: "var(--card-badge-critical-fg-color, #c00)" }}>{error}</Text>}
    </Stack>
  );
}

function ProductLine({ p }: { p: AdminProduct }) {
  return (
    <Flex gap={3} align="center">
      {p.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.imageUrl} alt="" width={36} height={36} style={{ objectFit: "cover", borderRadius: 4 }} />
      ) : (
        <Box style={{ width: 36, height: 36 }} />
      )}
      <Box flex={1}>
        <Text size={1} weight="semibold" textOverflow="ellipsis">{p.name}</Text>
        <Box marginTop={1}>
          <Text size={0} muted>
            {p.brandName} · {p.sku ?? "no SKU"} · {p.retailPrice !== null ? `retail ${usd(p.retailPrice)}` : "no retail price"}
          </Text>
        </Box>
      </Box>
    </Flex>
  );
}

/**
 * Live preview under the dealer price: retail, the regular dealer price, and what dealers
 * will see (sale with the old price crossed out, or just the new price).
 */
export function DealerPricePreview({ values }: { values: Values }) {
  const product = useLinkedProduct(values);
  const value = typeof values.dealerPrice === "number" ? values.dealerPrice : null;

  let preview: React.ReactNode;
  if (product === "none") preview = <Text size={1} muted>Pick the product above to preview prices.</Text>;
  else if (product === "loading") preview = <Spinner muted />;
  else if (product === "signin") preview = <SignInHint />;
  else if (product === null) preview = <Text size={1} muted>This product isn&apos;t in the synced catalog (it may have been removed from the store).</Text>;
  else {
    const regular = product.regularPrice;
    const { scheduled, ended } = saleWindow(values.saleStarts, values.saleEnds);
    let tone: "positive" | "caution" | "default" = "default";
    let verdict = "No dealer price set here: dealers pay the regular dealer price.";
    if (value !== null) {
      if (regular !== null && value < regular) {
        tone = "positive";
        verdict = `Dealers see ${usd(value)} with ${usd(regular)} crossed out and a Sale badge (save ${Math.round((1 - value / regular) * 100)}%).`;
      } else if (regular !== null && value > regular) {
        tone = "caution";
        verdict = `Higher than the regular dealer price: dealers simply pay ${usd(value)}.`;
      } else verdict = `Dealers pay ${usd(value)}.`;
      if (scheduled) verdict += ` Starts ${new Date(String(values.saleStarts)).toLocaleString()}; until then they pay the regular price.`;
      if (ended) {
        tone = "caution";
        verdict = "The sale dates have passed, so dealers pay the regular price again.";
      }
    }
    preview = (
      <Stack gap={2}>
        <Text size={1}>Retail: <strong>{product.retailPrice !== null ? usd(product.retailPrice) : "—"}</strong></Text>
        <Text size={1}>
          Regular dealer price: <strong>{regular !== null ? usd(regular) : "—"}</strong>
          {product.brandDiscountPercent ? ` (${product.brandDiscountPercent}% brand discount)` : " (no brand discount set)"}
        </Text>
        <Card padding={2} radius={2} tone={tone} border>
          <Text size={1}>{verdict}</Text>
        </Card>
        <Text size={0} muted>A dealer&apos;s volume tier or a running promotion can still lower the price further.</Text>
      </Stack>
    );
  }

  return (
    <Card padding={3} radius={2} tone="transparent" border>
      {preview}
    </Card>
  );
}
