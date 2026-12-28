import Link from "next/link";
import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { accessLog, db, pageViews, users } from "@/lib/db";
import { requireCapability } from "@/lib/auth/session";

const EVENTS = {
  sign_in: { label: "Signed in", style: "bg-green-100 text-green-800" },
  sign_out: { label: "Signed out", style: "bg-panel text-muted" },
  sign_in_failed: { label: "Failed sign-in", style: "bg-amber-100 text-amber-900" },
  two_factor_failed: { label: "Wrong 2FA code", style: "bg-amber-100 text-amber-900" },
  locked_out: { label: "Locked out", style: "bg-red-100 text-red-800" },
  email_change_requested: { label: "Email change asked", style: "bg-blue-100 text-blue-800" },
  email_changed: { label: "Email changed", style: "bg-blue-100 text-blue-800" },
} as const;
const PROBLEMS = ["sign_in_failed", "two_factor_failed", "locked_out"];

/** `%` and `_` typed in the search box mean themselves, not wildcards. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function AccessLogPage({ searchParams }: PageProps<"/admin/settings/access">) {
  await requireCapability("logs.view");
  const sp = await searchParams;
  const view = str(sp.view) === "pages" ? "pages" : "signins";
  const problemsOnly = str(sp.only) === "problems";
  const q = str(sp.q).trim().slice(0, 200);

  const href = (p: { view?: string; only?: string; q?: string }) => {
    const u = new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1]));
    return `/admin/settings/access${u.size ? `?${u}` : ""}`;
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Access log</h1>
        <p className="text-sm text-muted">
          {view === "signins"
            ? "The last 200 sign-ins, sign-outs and failed attempts, newest first. Kept for 180 days."
            : "The last 200 pages viewed, newest first. Visitors who aren't signed in show as an anonymous ID that changes daily (no IP addresses are kept for page views)."}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex gap-2">
          <Link href={href({ q })} className={view === "signins" ? "btn" : "btn-ghost"}>Sign-ins</Link>
          <Link href={href({ view: "pages", q })} className={view === "pages" ? "btn" : "btn-ghost"}>Page views</Link>
          {view === "signins" && (
            <Link href={href({ only: problemsOnly ? undefined : "problems", q })} className={`${problemsOnly ? "btn" : "btn-ghost"} ml-2`}>
              Failed attempts only
            </Link>
          )}
        </div>
        <form className="flex gap-2" role="search">
          {view === "pages" && <input type="hidden" name="view" value="pages" />}
          {problemsOnly && <input type="hidden" name="only" value="problems" />}
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder={view === "pages" ? "Email or page" : "Email or IP address"}
            aria-label="Search the access log"
            className="input w-64"
          />
          <button className="btn">Search</button>
          {q && <Link href={href({ view: view === "pages" ? "pages" : undefined, only: problemsOnly ? "problems" : undefined })} className="btn-ghost">Clear</Link>}
        </form>
      </div>

      {view === "signins" ? <SignIns q={q} problemsOnly={problemsOnly} /> : <PageViews q={q} />}
    </div>
  );
}

async function SignIns({ q, problemsOnly }: { q: string; problemsOnly: boolean }) {
  const rows = await db()
    .select({
      id: accessLog.id, event: accessLog.event, email: accessLog.email, ip: accessLog.ip, userAgent: accessLog.userAgent,
      createdAt: accessLog.createdAt, name: users.name, company: users.company,
    })
    .from(accessLog)
    .leftJoin(users, eq(users.id, accessLog.userId))
    .where(and(
      problemsOnly ? inArray(accessLog.event, PROBLEMS) : undefined,
      q ? or(ilike(accessLog.email, like(q)), ilike(accessLog.ip, like(q))) : undefined,
    ))
    .orderBy(desc(accessLog.createdAt))
    .limit(200);

  if (!rows.length) return <p className="text-muted">{q || problemsOnly ? "Nothing matches." : "No sign-ins recorded yet."}</p>;
  return (
    <div className="card overflow-x-auto p-0">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-panel text-xs text-muted">
          <tr>
            <th className="px-3 py-2">When</th>
            <th className="px-3 py-2">What</th>
            <th className="px-3 py-2">Who</th>
            <th className="px-3 py-2">IP address</th>
            <th className="px-3 py-2">Browser</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => {
            const ev = EVENTS[r.event as keyof typeof EVENTS] ?? { label: r.event, style: "bg-panel text-muted" };
            return (
              <tr key={r.id} className="align-top">
                <td className="whitespace-nowrap px-3 py-2 text-muted">{r.createdAt.toLocaleString()}</td>
                <td className="px-3 py-2"><span className={`badge whitespace-nowrap ${ev.style}`}>{ev.label}</span></td>
                <td className="px-3 py-2">
                  <p>{r.email ?? "—"}</p>
                  {r.name && <p className="text-xs text-muted">{r.company ? `${r.name} · ${r.company}` : r.name}</p>}
                  {!r.name && r.event !== "sign_out" && <p className="text-xs text-muted">No account with this email</p>}
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{r.ip ?? "—"}</td>
                <td className="max-w-72 truncate px-3 py-2 text-xs text-muted" title={r.userAgent ?? undefined}>{browser(r.userAgent)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

async function PageViews({ q }: { q: string }) {
  const rows = await db()
    .select({
      id: pageViews.id, path: pageViews.path, visitor: pageViews.visitor, role: pageViews.role, country: pageViews.country,
      device: pageViews.device, referrerHost: pageViews.referrerHost, createdAt: pageViews.createdAt, email: users.email, name: users.name,
    })
    .from(pageViews)
    .leftJoin(users, eq(users.id, pageViews.userId))
    .where(q ? or(ilike(users.email, like(q)), ilike(pageViews.path, like(q))) : undefined)
    .orderBy(desc(pageViews.createdAt))
    .limit(200);

  if (!rows.length) return <p className="text-muted">{q ? "Nothing matches." : "No page views recorded yet."}</p>;
  return (
    <div className="card overflow-x-auto p-0">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-panel text-xs text-muted">
          <tr>
            <th className="px-3 py-2">When</th>
            <th className="px-3 py-2">Page</th>
            <th className="px-3 py-2">Who</th>
            <th className="px-3 py-2">Device</th>
            <th className="px-3 py-2">Came from</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.id} className="align-top">
              <td className="whitespace-nowrap px-3 py-2 text-muted">{r.createdAt.toLocaleString()}</td>
              <td className="break-all px-3 py-2 font-mono text-xs">{r.path}</td>
              <td className="px-3 py-2">
                {r.email ? (
                  <>
                    <p>{r.email}</p>
                    <p className="text-xs text-muted">{[r.name, r.role].filter(Boolean).join(" · ")}</p>
                  </>
                ) : (
                  <span className="text-muted" title="Anonymous visitor ID; changes every day">Visitor {r.visitor.slice(0, 6)}</span>
                )}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-xs text-muted">{[r.device, r.country].filter(Boolean).join(" · ")}</td>
              <td className="px-3 py-2 text-xs text-muted">{r.referrerHost ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Chrome on Windows" from a user-agent string; the full string is in the tooltip. */
function browser(ua: string | null): string {
  if (!ua) return "—";
  const name = /edg\//i.test(ua) ? "Edge" : /opr\//i.test(ua) ? "Opera" : /firefox\//i.test(ua) ? "Firefox" : /chrome\//i.test(ua) ? "Chrome" : /safari\//i.test(ua) ? "Safari" : "Other";
  const os = /iphone|ipad/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "macOS" : /linux/i.test(ua) ? "Linux" : "";
  return os ? `${name} on ${os}` : name;
}
