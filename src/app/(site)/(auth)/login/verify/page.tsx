import Link from "next/link";
import { redirect } from "next/navigation";
import { getTwoFactorUser } from "@/lib/auth/session";
import { EMAIL_CODE_MINUTES } from "@/lib/auth/email-code";
import { ResendCodeForm, VerifyForm } from "./form";

export default async function VerifyLoginPage() {
  const pending = await getTwoFactorUser();
  if (!pending) redirect("/login");
  const byEmail = pending.user.twoFactorMethod === "email";
  const hasRecoveryCodes = (pending.user.recoveryCodeHashes?.length ?? 0) > 0;
  return (
    <>
      <h1 className="text-lg font-semibold">Two-step verification</h1>
      {byEmail ? (
        <p className="mt-1 text-sm text-muted">
          We emailed a 6-digit code to <span className="font-medium text-fg">{pending.user.email}</span>. Enter it below. It expires in{" "}
          {EMAIL_CODE_MINUTES} minutes.
        </p>
      ) : (
        <p className="mt-1 text-sm text-muted">
          Open your authenticator app and enter the 6-digit code for <span className="font-medium text-fg">{pending.user.email}</span>.
        </p>
      )}
      <VerifyForm />
      {byEmail && <ResendCodeForm />}
      <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
        {byEmail
          ? `No email? Check your spam folder, or send a new code above.${hasRecoveryCodes ? " You can also enter a recovery code." : ""} Still stuck? Contact us.`
          : "Lost your phone? Enter one of your recovery codes instead. No codes left? Contact us to turn off two-step verification."}{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">Start over</Link>
      </p>
    </>
  );
}
