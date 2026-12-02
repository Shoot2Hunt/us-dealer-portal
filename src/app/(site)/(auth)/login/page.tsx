import Link from "next/link";
import { getSiteSettings } from "@/sanity/content";
import { LoginForm } from "./form";
import { captchaSiteKey } from "@/lib/recaptcha";
import { SignedOutNotice } from "./signed-out-notice";
import { IDLE_MINUTES } from "@/lib/auth/token";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, signedOut, reason } = await searchParams;
  const [s, captchaKey] = await Promise.all([getSiteSettings(), captchaSiteKey("login")]);
  return (
    <>
      {reason === "idle" ? (
        <SignedOutNotice message={`You were signed out after ${IDLE_MINUTES} minutes of inactivity.`} />
      ) : (
        signedOut === "1" && <SignedOutNotice />
      )}
      <h1 className="text-lg font-semibold">Dealer sign in</h1>
      {s.loginMessage && <p className="mt-1 text-sm text-muted">{s.loginMessage}</p>}
      {/* Only plain same-site paths get through; the sign-in action checks again (safeNext). */}
      <LoginForm captchaKey={captchaKey} next={typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && next.length <= 500 ? next : ""} />
      <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
        Not a dealer yet?{" "}
        <Link href="/request-access" className="font-medium text-accent hover:underline">
          Request access
        </Link>{" "}
        through one of our brands.
      </p>
    </>
  );
}
