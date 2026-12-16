"use client";

import { useEffect } from "react";
import type { Values } from "../../lib/admin-data/defs";

/**
 * Studio → the portal's /api/admin/data. Studio runs on the portal's own site, so the portal
 * session cookie comes along: the admin must be signed in to the portal in this browser.
 */

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string; errors?: Record<string, string> };

const base = (collection: string, id?: string) => `/api/admin/data/${encodeURIComponent(collection)}${id ? `/${encodeURIComponent(id)}` : ""}`;

async function call<T>(method: string, url: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as (T & { error?: string; errors?: Record<string, string> }) | null;
    if (res.ok && json) return { ok: true, data: json };
    const error =
      res.status === 401
        ? "Sign in to the dealer portal as an admin in this browser, then try again."
        : res.status === 403
          ? "Your portal role can't open this. Only admins and super admins can change site-wide settings and custom plugins."
          : json?.error ?? `Something went wrong (error ${res.status}). Try again in a moment.`;
    return { ok: false, status: res.status, error, errors: json?.errors };
  } catch {
    return { ok: false, status: 0, error: "Couldn't reach the portal. Check your connection and try again." };
  }
}

export const listRecords = (collection: string) => call<{ records: Values[] }>("GET", base(collection));
export const getRecord = (collection: string, id: string) => call<{ record: Values }>("GET", base(collection, id));
export const getSettings = (collection: string) => call<{ record: Values }>("GET", base(collection));
export const createRecord = (collection: string, values: Values) => call<{ id: string; record: Values }>("POST", base(collection), { values });
export const updateRecord = (collection: string, id: string, values: Values, baseUpdatedAt?: string) =>
  call<{ id: string; record: Values }>("PUT", base(collection, id), { values, baseUpdatedAt });
export const saveSettings = (collection: string, values: Values, baseUpdatedAt?: string) => call<{ id: string; record: Values }>("PUT", base(collection), { values, baseUpdatedAt });
export const deleteRecord = (collection: string, id: string) => call<{ id: string }>("DELETE", base(collection, id));
export const newMessageCount = () => call<{ count: number }>("GET", `${base("contactMessages")}?count=new`);

// --- Keeping open panes in step -----------------------------------------------------

const EVENT = "portal-data-changed";

/** Tell every open list in this Studio tab that a collection changed. */
export function announceChange(collection: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: collection }));
}

/** Run `fn` when a collection changes in this tab, and when the tab comes back into view. */
export function useDataChanged(collection: string, fn: () => void) {
  useEffect(() => {
    const onChange = (e: Event) => {
      if ((e as CustomEvent<string>).detail === collection) fn();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") fn();
    };
    window.addEventListener(EVENT, onChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(EVENT, onChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [collection, fn]);
}
