"use client";

import { useState, useTransition } from "react";
import type { CatalogSettings } from "@/lib/portal-data";
import { showToast } from "@/components/toaster";
import { saveCatalogSettings } from "./actions";

/** On/off switches that save as soon as they're flipped. */
export function CatalogForm({ initial }: { initial: CatalogSettings }) {
  const [settings, setSettings] = useState(initial);
  const [pending, startTransition] = useTransition();

  const set = (patch: Partial<CatalogSettings>, message: string) => {
    const before = settings;
    const next = { ...settings, ...patch };
    setSettings(next); // optimistic
    startTransition(async () => {
      const r = await saveCatalogSettings(next).catch(() => ({ ok: false as const, error: "Couldn't save. Please try again." }));
      if (r.ok) {
        setSettings(r.settings);
        showToast(message);
      } else {
        setSettings(before);
        showToast(r.error, { ok: false });
      }
    });
  };

  return (
    <div className="card divide-y divide-line p-0">
      <Switch
        id="hide-backorder"
        title="Hide items on backorder"
        description='Items WooCommerce marks "On backorder" are hidden from dealers everywhere (Inventory, product pages, saved items) and can’t be checked out. Back-in-stock emails wait until there’s real stock.'
        on={settings.hideBackorder}
        disabled={pending}
        onChange={(on) => set({ hideBackorder: on }, on ? "Items on backorder are now hidden from dealers." : "Items on backorder are shown to dealers again.")}
      />
    </div>
  );
}

function Switch({ id, title, description, on, disabled, onChange }: { id: string; title: string; description: string; on: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-6 p-5">
      <div>
        <label htmlFor={id} className="font-semibold">{title}</label>
        <p id={`${id}-desc`} className="mt-1 max-w-2xl text-sm text-muted">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={on}
        aria-describedby={`${id}-desc`}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${on ? "bg-accent" : "bg-line"}`}
      >
        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5.5" : "translate-x-0.5"}`} aria-hidden="true" />
      </button>
    </div>
  );
}
