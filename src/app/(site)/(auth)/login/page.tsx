import Link from "next/link";
import { redirect } from "next/navigation";
import { getSiteSettings } from "@/sanity/content";
import { LoginForm } from "./form";
import { captchaSiteKey } from "@/lib/recaptcha";
import { SignedOutNotice } from "./signed-out-notice";
import { IDLE_MINUTES } from "@/lib/auth/token";
import { safeNext } from "@/lib/auth/safe-next";
import { getCurrentUser } from "@/lib/auth/session";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, signedOut, reason } = await searchParams;
  // Still signed in (say, "Remember me" and a bookmark to this page): straight to the portal.
  const user = await getCurrentUser();
  if (user) redirect((typeof next === "string" && safeNext(next)) || (user.role === "dealer" ? "/inventory" : "/admin"));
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
      {/* Only plain same-site paths get through; the sign-in action checks again. */}
      <LoginForm captchaKey={captchaKey} next={typeof next === "string" ? safeNext(next) : ""} />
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
