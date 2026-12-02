"use client";

import { useState } from "react";
import { Box, Button, Card, Container, Heading, Stack, Text } from "@sanity/ui";
import { ResetIcon } from "@sanity/icons/Reset";

type Result = { tone: "positive" | "caution" | "critical"; message: string };

/**
 * Studio → Settings → Cache. One button that clears the portal's cache through
 * /api/admin/cache, which checks the portal sign-in (admins and super admins).
 */
export function CachePane() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function purge() {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/admin/cache", { method: "POST", credentials: "same-origin", cache: "no-store" });
      if (res.ok) {
        const at = new Date((await res.json()).purgedAt).toLocaleTimeString();
        setResult({ tone: "positive", message: `Cache purged at ${at}. Every page will load fresh content on its next visit.` });
      } else if (res.status === 401) {
        setResult({ tone: "caution", message: "Sign in to the dealer portal (in this browser) as an admin, then try again." });
      } else if (res.status === 403) {
        setResult({ tone: "caution", message: "Only admins and super admins can purge the cache." });
      } else {
        setResult({ tone: "critical", message: `Couldn't purge the cache (error ${res.status}). Try again in a minute.` });
      }
    } catch {
      setResult({ tone: "critical", message: "Couldn't reach the portal. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container width={1} padding={4}>
      <Stack gap={5}>
        <Stack gap={3}>
          <Heading size={2}>Cache</Heading>
          <Text muted size={1}>
            The portal keeps a copy of your Studio content and its pages so they load quickly. Published changes normally show
            within 30 seconds. If something still looks out of date (a price, a page, the menu, a setting), purge the cache to rebuild
            everything from scratch.
          </Text>
        </Stack>

        <Card padding={4} radius={3} shadow={1}>
          <Stack gap={4}>
            <Stack gap={2}>
              <Text weight="semibold">Purge cache</Text>
              <Text muted size={1}>
                Safe to use at any time. Nothing is deleted: the first visit to each page afterwards is a little slower while it
                rebuilds. Stock comes from the stores, not this cache: use Admin → Store sync for that.
              </Text>
            </Stack>
            <Box>
              <Button icon={ResetIcon} text={busy ? "Purging…" : "Purge cache now"} tone="caution" onClick={purge} disabled={busy} loading={busy} />
            </Box>
            {result && (
              <Card padding={3} radius={2} tone={result.tone} border>
                <Text size={1}>{result.message}</Text>
              </Card>
            )}
          </Stack>
        </Card>
      </Stack>
    </Container>
  );
}
