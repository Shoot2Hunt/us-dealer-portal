import Link from "next/link";
import { cookies } from "next/headers";
import { getSiteSettings } from "@/sanity/content";
import { STORES } from "@/lib/woo/stores";
import { RequestAccessForm } from "./form";
import { captchaSiteKey } from "@/lib/recaptcha";
import { DRAFT_COOKIE, parseDraft } from "./draft";
import { NET30_AGREEMENT_PATH, NET30_AGREEMENT_READY } from "@/lib/payment-terms";

export default async function RequestAccessPage() {
  const [s, jar, captchaKey] = await Promise.all([getSiteSettings(), cookies(), captchaSiteKey("requestAccess")]);
  // This browser's own saved draft, if any (a session cookie only this page receives).
  const draft = parseDraft(jar.get(DRAFT_COOKIE)?.value);
  return (
    <>
      <h1 className="text-lg font-semibold">Request dealer access</h1>
      {/* Requests go to the portal's own brand (src/lib/brands.ts); dealers don't pick one. The intro
          is shown by the form, so it disappears once the request is sent. */}
      <RequestAccessForm
        brand={STORES[0].key}
        intro={s.requestAccessIntro ?? "Send your FFL and SOT and we'll email you a link to set your password. You can order right away; orders ship once we've verified your licenses."}
        initialDraft={draft}
        captchaKey={captchaKey}
        agreementUrl={NET30_AGREEMENT_READY ? NET30_AGREEMENT_PATH : null}
      />
      <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
        Already have an account? <Link href="/login" className="font-medium text-accent hover:underline">Sign in</Link>
      </p>
    </>
  );
}
