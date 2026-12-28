"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { showToast } from "@/components/toaster";
import type { LatestReply } from "@/lib/contact-reply-shared";

const EVERY_MS = 20_000;

/** While Messages is open, pops up when someone answers by email, and shows it on the page. */
export function ReplyWatcher({ seen }: { seen: number }) {
  const router = useRouter();
  const last = useRef(seen);

  useEffect(() => {
    let busy = false;
    async function check() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const res = await fetch("/api/admin/messages/latest", { cache: "no-store" });
        const { latest } = (res.ok ? await res.json() : {}) as { latest?: LatestReply | null };
        if (latest && latest.id > last.current) {
          last.current = latest.id;
          const href = `/admin/messages/${encodeURIComponent(latest.messageId)}`;
          showToast(`${latest.name} replied: “${latest.text}”`, { icon: "icon-[lucide--mail]", href: window.location.pathname === href ? undefined : href });
          router.refresh();
        }
      } catch {
        // Offline for a moment: the next check catches up.
      } finally {
        busy = false;
      }
    }
    const timer = setInterval(check, EVERY_MS);
    // Straight away when they come back to this tab.
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);
  return null;
}
