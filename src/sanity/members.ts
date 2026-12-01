import "server-only";
import { projectId } from "./env";

/**
 * Sanity Studio has its own sign-in, so portal admins must also be members of the Sanity
 * project to edit content. With SANITY_MANAGE_TOKEN set (sanity.io/manage → API → Tokens,
 * a token with the Administrator role), adding an admin also emails them a Studio invite,
 * and removing one takes their Studio access away. Without it, invite people by hand at
 * the MANAGE_URL below.
 *
 * Uses Sanity's Access API: https://www.sanity.io/docs/http-reference/access
 */

const API = `https://api.sanity.io/v2025-07-11/access/project/${projectId}`;
/** Studio role given to portal admins. "editor" can edit and publish all content. */
const STUDIO_ROLE = process.env.SANITY_STUDIO_ROLE || "editor";

export const MANAGE_URL = `https://www.sanity.io/manage/project/${projectId}/members`;

export type StudioResult = { ok: true; message: string } | { ok: false; message: string };

const token = () => (projectId === "replaceme" ? undefined : process.env.SANITY_MANAGE_TOKEN);

async function call(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", ...init.headers },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json().catch(() => null);
  return { res, body };
}

const errorText = (res: Response, body: unknown) =>
  (body && typeof body === "object" && "message" in body && String(body.message)) || `HTTP ${res.status}`;

export async function inviteStudioMember(email: string): Promise<StudioResult> {
  if (!token()) return { ok: false, message: `Invite them to Sanity Studio by hand at ${MANAGE_URL} (or set SANITY_MANAGE_TOKEN to do this automatically).` };
  try {
    const { res, body } = await call("/invites", { method: "POST", body: JSON.stringify({ email, role: STUDIO_ROLE }) });
    if (res.ok) return { ok: true, message: `Sanity emailed them a Studio invite (${STUDIO_ROLE}).` };
    if (res.status === 409) return { ok: true, message: "They already have (or were already invited to) Sanity Studio." };
    return { ok: false, message: `Couldn't send the Studio invite: ${errorText(res, body)}. Invite them at ${MANAGE_URL}.` };
  } catch (err) {
    return { ok: false, message: `Couldn't reach Sanity for the Studio invite (${err instanceof Error ? err.message : "error"}). Invite them at ${MANAGE_URL}.` };
  }
}

/** Removes a person's Studio access (and any pending invite) when they stop being an admin. */
export async function removeStudioMember(email: string): Promise<StudioResult> {
  if (!token()) return { ok: false, message: `Remove them from Sanity Studio at ${MANAGE_URL}.` };
  try {
    const lower = email.toLowerCase();
    const { res, body } = await call(`/users?email=${encodeURIComponent(email)}`);
    if (!res.ok) return { ok: false, message: `Couldn't check Studio members: ${errorText(res, body)}. Remove them at ${MANAGE_URL}.` };
    const members: { sanityUserId: string; profile?: { email?: string } }[] = body?.data ?? [];
    const member = members.find((m) => m.profile?.email?.toLowerCase() === lower);
    if (member) {
      const del = await call(`/users/${encodeURIComponent(member.sanityUserId)}`, { method: "DELETE" });
      if (!del.res.ok) return { ok: false, message: `Couldn't remove their Studio access: ${errorText(del.res, del.body)}. Remove them at ${MANAGE_URL}.` };
    }
    // Revoke an invite they never accepted, too.
    const invites = await call("/invites");
    const pending: { id?: string; email?: string }[] = invites.res.ok ? (invites.body?.data ?? invites.body ?? []) : [];
    for (const inv of Array.isArray(pending) ? pending : []) {
      if (inv.id && inv.email?.toLowerCase() === lower) await call(`/invites/${encodeURIComponent(inv.id)}`, { method: "DELETE" });
    }
    return { ok: true, message: member ? "Removed their Sanity Studio access." : "They had no Sanity Studio access to remove." };
  } catch (err) {
    return { ok: false, message: `Couldn't reach Sanity (${err instanceof Error ? err.message : "error"}). Remove them at ${MANAGE_URL}.` };
  }
}
