import Link from "next/link";
import { findPendingEmailChange } from "@/lib/email-change";
import { ConfirmEmailForm } from "./form";

/** From the link in "Confirm your new email" (src/lib/email-change.ts). Works signed in or out. */
export default async function ConfirmEmailPage({ searchParams }: PageProps<"/confirm-email">) {
  const { token } = await searchParams;
  const user = typeof token === "string" && token ? await findPendingEmailChange(token) : null;
  if (!user?.pendingEmail || typeof token !== "string") {
    return (
      <>
        <h1 className="text-lg font-semibold">This link doesn&apos;t work any more</h1>
        <p className="mt-2 text-sm text-muted">
          It has expired, was already used, or a newer change replaced it. Sign in and ask for a new link under Your account → Profile.
        </p>
        <Link href="/account?tab=profile" className="btn mt-5 w-full">Go to your account</Link>
      </>
    );
  }
  return (
    <>
      <h1 className="text-lg font-semibold">Confirm your new email</h1>
      <p className="mt-1 text-sm text-muted">
        Hi {user.name}. Once you confirm, you&apos;ll sign in with this address instead of {user.email}, and portal emails will come here.
      </p>
      <ConfirmEmailForm token={token} email={user.pendingEmail} />
    </>
  );
}
