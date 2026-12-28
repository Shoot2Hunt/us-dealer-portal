"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};
/** False on the server and the first render: for anything in the viewer's time zone, which the server doesn't know. */
export const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

/** A date in the viewer's own time zone. */
export function LocalDate({ iso, time = false }: { iso: string; time?: boolean }) {
  const mounted = useMounted();
  if (!mounted) return null;
  return <time dateTime={iso}>{new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", ...(time ? { hour: "numeric", minute: "2-digit" } : {}) })}</time>;
}
