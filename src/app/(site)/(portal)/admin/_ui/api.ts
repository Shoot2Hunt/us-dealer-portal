import type { CollectionKey } from "@/lib/admin-data/defs";

/** Calls to the admin data API from the admin pages. Every failure comes back as a message. */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string; errors?: Record<string, string>; status?: number };

export async function api<T>(url: string, init: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, init);
    const body = (await res.json().catch(() => ({}))) as { error?: string; errors?: Record<string, string> };
    if (res.ok) return { ok: true, data: body as T };
    const error = res.status === 401 ? "You've been signed out. Sign in again in another tab, then try again here." : res.status === 403 ? "Your role can't change this." : (body.error ?? "Something went wrong. Try again in a moment.");
    return { ok: false, error, errors: body.errors, status: res.status };
  } catch {
    return { ok: false, error: "Couldn't reach the portal. Check your connection and try again." };
  }
}

export const json = (method: "POST" | "PUT" | "DELETE", body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const dataUrl = (collection: CollectionKey, id?: string) => `/api/admin/data/${collection}${id ? `/${encodeURIComponent(id)}` : ""}`;
