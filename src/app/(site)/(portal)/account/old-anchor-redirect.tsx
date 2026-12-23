"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** The account page used to be one long page; these anchors now live in a section (?tab=). */
const TAB_OF: Record<string, string> = {
  profile: "profile",
  "payment-terms": "payments",
  "payment-method": "payments",
  notifications: "notifications",
  password: "security",
  "two-factor": "security",
  sessions: "security",
};

/** Opens the right section for an old link like /account#two-factor (sent emails, bookmarks). */
export function OldAnchorRedirect({ hasTab }: { hasTab: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    const tab = TAB_OF[hash];
    if (hasTab || !tab) return;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    router.replace(`${url.pathname}${url.search}#${hash}`);
  }, [hasTab, router]);
  return null;
}
