"use client";

import { THEME_PRESETS, type Palette } from "@/lib/theme";
import type { Values } from "@/lib/admin-data/defs";

const HEX = /^#[0-9a-f]{6}$/i;
const hexOr = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim() : fallback);
const mix = (color: string, other: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, ${other})`;
type Colors = Pick<Palette, "accent" | "accentSoft" | "ink" | "headerEnd" | "gold">;

/** A tiny portal page in the theme's colors: header, a banner with a button, a row of products. */
function Mockup({ p }: { p: Colors }) {
  const bar = (width: string, background: string, height = 4) => <span className="block rounded-sm" style={{ width, height, background }} />;
  return (
    <span className="flex aspect-4/3 flex-col bg-white" aria-hidden="true">
      <span className="flex items-center gap-[6%] px-[7%] py-[6%]" style={{ background: `linear-gradient(90deg, ${p.ink}, ${p.headerEnd})` }}>
        <span className="h-3.5 w-3.5 rounded-sm" style={{ background: p.accent }} />
        <span className="flex flex-1 gap-1.5">{["18%", "14%", "20%"].map((w) => <span key={w} className="h-1 rounded-sm bg-white/55" style={{ width: w }} />)}</span>
        {bar("14%", p.gold, 7)}
      </span>
      <span className="flex flex-col gap-1.5 px-[7%] py-[7%]" style={{ background: p.accentSoft }}>
        {bar("62%", p.ink, 7)}
        {bar("44%", mix(p.ink, "white", 45))}
        {bar("26%", p.accent, 12)}
      </span>
      <span className="grid flex-1 grid-cols-3 gap-[6%] px-[7%] py-[6%]">
        {[0, 1, 2].map((i) => (
          <span key={i} className="flex flex-col gap-1 rounded-sm border border-[#e5e7eb] p-1">
            <span className="min-h-3 flex-1 rounded-sm bg-[#eef0f3]" />
            {bar("80%", p.ink, 3)}
            {bar("40%", p.accent, 3)}
          </span>
        ))}
      </span>
    </span>
  );
}

/** The color theme as cards, like WordPress's Themes screen. "Custom" previews the colors being picked. */
export function ThemeCards({ value, values, onChange, labelledBy }: { value: unknown; values: Values; onChange: (v: string) => void; labelledBy: string }) {
  const rust = THEME_PRESETS.rust.palette;
  const accent = hexOr(values.customAccent, rust.accent), ink = hexOr(values.customInk, rust.ink);
  const themes: { key: string; title: string; palette: Colors }[] = [
    ...Object.entries(THEME_PRESETS).map(([key, t]) => ({ key, title: t.title, palette: t.palette })),
    { key: "custom", title: "Custom colors", palette: { accent, accentSoft: mix(accent, "white", 10), ink, headerEnd: mix(accent, ink, 28), gold: hexOr(values.customGold, rust.gold) } },
  ];
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-2 gap-4 lg:grid-cols-3">
      {themes.map((t) => (
        <label key={t.key} className="cursor-pointer overflow-hidden rounded border border-line has-checked:border-accent has-checked:ring-2 has-checked:ring-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
          <Mockup p={t.palette} />
          <span className="flex items-center gap-2 border-t border-line px-3 py-2 text-sm font-medium"><input type="radio" name="theme-preset" checked={value === t.key} onChange={() => onChange(t.key)} /> {t.title}</span>
        </label>
      ))}
    </div>
  );
}
