"use client";

import { Button, Card, Flex, Grid, Text } from "@sanity/ui";
import { set, useFormValue, type StringInputProps } from "sanity";
import { THEME_PRESETS, type Palette } from "../../lib/theme";

const HEX = /^#[0-9a-f]{6}$/i;
const hexOr = (v: unknown, fallback: string) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim() : fallback);
const mix = (color: string, other: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, ${other})`;

/** A tiny portal page in the theme's colors: header, hero with a button, a row of product cards. */
function Mockup({ p }: { p: Pick<Palette, "accent" | "accentSoft" | "ink" | "headerEnd" | "gold"> }) {
  const line = (w: string, bg: string, h = 4) => <div style={{ width: w, height: h, borderRadius: 2, background: bg }} />;
  return (
    <div style={{ aspectRatio: "4 / 3", background: "#fff", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ background: `linear-gradient(90deg, ${p.ink}, ${p.headerEnd})`, padding: "8% 7% 7%", display: "flex", alignItems: "center", gap: "6%" }}>
        <div style={{ width: 14, height: 14, borderRadius: 3, background: p.accent }} />
        <div style={{ display: "flex", gap: 6, flex: 1 }}>{["18%", "14%", "20%"].map((w) => <div key={w} style={{ width: w, height: 4, borderRadius: 2, background: "rgba(255,255,255,.55)" }} />)}</div>
        <div style={{ width: "14%", height: 7, borderRadius: 4, background: p.gold }} />
      </div>
      <div style={{ background: p.accentSoft, padding: "8% 7%", display: "flex", flexDirection: "column", gap: 6 }}>
        {line("62%", p.ink, 7)}
        {line("44%", mix(p.ink, "white", 45))}
        <div style={{ width: "26%", height: 12, borderRadius: 3, background: p.accent, marginTop: 4 }} />
      </div>
      <div style={{ flex: 1, padding: "6% 7%", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "6%" }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ border: "1px solid #e5e7eb", borderRadius: 3, padding: 5, display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ flex: 1, minHeight: 14, borderRadius: 2, background: "#eef0f3" }} />
            {line("80%", p.ink, 3)}
            {line("40%", p.accent, 3)}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The "Color theme" field as a grid of theme cards (like WordPress's Themes screen):
 * each card previews the portal in that theme, the active one is highlighted.
 */
export function ThemePresetInput(props: StringInputProps) {
  const { value, onChange, readOnly } = props;
  const customAccent = useFormValue(["customAccent"]);
  const customInk = useFormValue(["customInk"]);
  const customGold = useFormValue(["customGold"]);
  const active = value ?? "rust";

  const rust = THEME_PRESETS.rust.palette;
  const accent = hexOr(customAccent, rust.accent);
  const ink = hexOr(customInk, rust.ink);
  const themes = [
    ...Object.entries(THEME_PRESETS).map(([key, t]) => ({ key, title: t.title.replace(" (default)", ""), palette: t.palette as Palette })),
    {
      key: "custom",
      title: "Custom colors",
      palette: { accent, accentSoft: mix(accent, "white", 10), ink, headerEnd: mix(accent, ink, 28), gold: hexOr(customGold, rust.gold) },
    },
  ];

  return (
    <Grid gridTemplateColumns={[1, 2, 3]} gap={4} role="radiogroup" aria-label="Color theme">
      {themes.map(({ key, title, palette }) => {
        const isActive = key === active;
        const pick = () => !readOnly && !isActive && onChange(set(key));
        return (
          <Card
            key={key}
            radius={2}
            shadow={isActive ? 3 : 1}
            overflow="hidden"
            role="radio"
            aria-checked={isActive}
            tabIndex={0}
            onClick={pick}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), pick())}
            className="theme-card"
            style={{ cursor: isActive || readOnly ? "default" : "pointer", outline: isActive ? `2px solid ${palette.accent}` : undefined }}
          >
            <Mockup p={palette} />
            {isActive ? (
              <Flex align="center" style={{ background: palette.accent, minHeight: 52, padding: "0 16px" }}>
                <Text size={2} style={{ color: "#fff" }}>
                  <strong>Active:</strong> {title}
                </Text>
              </Flex>
            ) : (
              <Flex align="center" justify="space-between" gap={2} style={{ minHeight: 52, padding: "0 16px", borderTop: "1px solid var(--card-border-color)" }}>
                <Text size={2} weight="semibold">{title}</Text>
                {!readOnly && <Button className="theme-card-activate" mode="ghost" fontSize={1} padding={2} text="Activate" tabIndex={-1} />}
              </Flex>
            )}
          </Card>
        );
      })}
      <style>{`
        .theme-card { transition: box-shadow .15s; }
        .theme-card .theme-card-activate { opacity: 0; transition: opacity .15s; }
        .theme-card:hover .theme-card-activate, .theme-card:focus-visible .theme-card-activate { opacity: 1; }
      `}</style>
    </Grid>
  );
}
