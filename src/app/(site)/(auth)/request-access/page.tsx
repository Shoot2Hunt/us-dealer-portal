import Link from "next/link";
import { cookies } from "next/headers";
import { getSiteSettings } from "@/sanity/content";
import { STORES } from "@/lib/woo/stores";
import { RequestAccessForm } from "./form";
import { captchaSiteKey } from "@/lib/recaptcha";
import { DRAFT_COOKIE, parseDraft } from "./draft";

export default async function RequestAccessPage() {
  const [s, jar, captchaKey] = await Promise.all([getSiteSettings(), cookies(), captchaSiteKey("requestAccess")]);
  // This browser's own saved draft, if any (a session cookie only this page receives).
  const draft = parseDraft(jar.get(DRAFT_COOKIE)?.value);
  return (
    <>
      <h1 className="text-lg font-semibold">Request dealer access</h1>
      <p className="mt-1 text-sm text-muted">{s.requestAccessIntro ?? "Our team will verify your license and email you a link to set your password."}</p>
      {/* Requests go to the portal's own brand (src/lib/brands.ts); dealers don't pick one. */}
      <RequestAccessForm brand={STORES[0].key} initialDraft={draft} captchaKey={captchaKey} />
      <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
        Already approved? <Link href="/login" className="font-medium text-accent hover:underline">Sign in</Link>
      </p>
    </>
  );
}
