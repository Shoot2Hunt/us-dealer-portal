import Link from "next/link";
import { SetPasswordForm } from "./form";
import { getSecuritySettings } from "@/lib/portal-data";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/session";

export default async function SetPasswordPage({ searchParams }: PageProps<"/set-password">) {
  const { token, reset } = await searchParams;
  if (typeof token !== "string" || !token) {
    return (
      <p className="text-sm">
        This link is missing its token. Use the link from your email, or{" "}
        <Link href="/forgot-password" className="font-medium text-accent hover:underline">request a new one</Link>.
      </p>
    );
  }
  const isReset = reset === "1";
  // For the strength meter. The email check happens on the server, once the link is matched to an account.
  const p = await getSecuritySettings();
  const policy = { min: Math.max(MIN_PASSWORD_LENGTH, p.passwordMinLength), blockCommon: p.blockCommonPasswords };
  return (
    <>
      <h1 className="text-lg font-semibold">{isReset ? "Choose a new password" : "Set your password"}</h1>
      <p className="mt-1 text-sm text-muted">
        {isReset ? "Pick a new password for your dealer account." : "Your dealer account is approved. Choose a password to sign in."}
      </p>
      <SetPasswordForm token={token} policy={policy} />
    </>
  );
}
