"use client";

import { useEffect, useRef, useState } from "react";
import { FORMATS, fromHex, toHex, type Hsv } from "@/lib/color";
import { isHexColor } from "@/lib/rich-text";

const BASICS: [string, string][] = [["Black", "#16181d"], ["Gray", "#646a75"], ["Red", "#c62828"], ["Orange", "#c2570c"], ["Green", "#2e7d32"], ["Blue", "#1d5fbf"], ["Purple", "#7b3fa0"]];

/** The portal's own colors first, as the chosen theme sets them (src/lib/theme.ts). */
function swatches(): [string, string][] {
  const css = getComputedStyle(document.documentElement);
  const theme = ([["Theme color", "--color-accent"], ["Theme gold", "--color-gold"]] as const).map(([name, v]): [string, string] => [name, css.getPropertyValue(v).trim().toLowerCase()]);
  return [...theme.filter(([, c]) => isHexColor(c)), ...BASICS];
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * A color picker like Google's: a shade square, a hue slider and the color in every format.
 * Nothing changes until Apply. Closes on Esc or a click elsewhere (`anchor` is the button that
 * opens it, which closes it by itself). Only render it in the browser, once opened.
 */
export function ColorPopup({ value, anchor, onApply, onRemove, onClose }: { value?: string; anchor: React.RefObject<HTMLElement | null>; onApply: (color: string) => void; onRemove?: () => void; onClose: () => void }) {
  const [presets] = useState(swatches);
  const [color, setColor] = useState<Hsv>(() => fromHex(value ?? presets[0]![1])!);
  const [copied, setCopied] = useState(false);
  const popup = useRef<HTMLDivElement>(null);
  const square = useRef<HTMLDivElement>(null);
  const hex = toHex(color);
  const apply = () => onApply(hex);

  useEffect(() => square.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!popup.current?.contains(at) && !anchor.current?.contains(at)) onClose();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [anchor, onClose]);

  function pickShade(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const s = clamp((e.clientX - box.left) / box.width), v = clamp(1 - (e.clientY - box.top) / box.height);
    setColor((c) => ({ ...c, s, v }));
  }

  return (
    <div
      ref={popup} role="dialog" aria-label="Color picker"
      className="absolute left-2 top-full z-30 mt-1 w-[min(26rem,calc(100%-1rem))] overflow-hidden rounded-lg border border-line bg-surface shadow-xl"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h3 className="font-medium">Color picker</h3>
        <button type="button" aria-label="Close" className="flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-panel" onClick={onClose}><span className="icon-[lucide--x] h-4 w-4" aria-hidden="true" /></button>
      </div>
      <div className="flex h-44">
        <div className="w-1/3" style={{ backgroundColor: hex }} aria-hidden="true" />
        <div
          ref={square} tabIndex={0} role="slider" aria-label="Shade. Left and right change the saturation, up and down the brightness."
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(color.s * 100)} aria-valuetext={`Saturation ${Math.round(color.s * 100)}%, brightness ${Math.round(color.v * 100)}%`}
          className="relative flex-1 cursor-crosshair touch-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
          style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${color.h} 100% 50%)` }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pickShade(e); }}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && pickShade(e)}
          onKeyDown={(e) => {
            if (e.key === "Enter") return apply();
            const by = e.shiftKey ? 0.1 : 0.01;
            const s = e.key === "ArrowRight" ? by : e.key === "ArrowLeft" ? -by : 0, v = e.key === "ArrowUp" ? by : e.key === "ArrowDown" ? -by : 0;
            if (!s && !v) return;
            e.preventDefault();
            setColor((c) => ({ ...c, s: clamp(c.s + s), v: clamp(c.v + v) }));
          }}
        >
          <span className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]" style={{ left: `${color.s * 100}%`, top: `${(1 - color.v) * 100}%`, backgroundColor: hex }} />
        </div>
      </div>
      <div className="space-y-4 p-4">
        <input
          type="range" min={0} max={360} aria-label="Hue" value={Math.round(color.h)} onChange={(e) => setColor({ ...color, h: Number(e.target.value) })}
          className="block h-2 w-full cursor-pointer appearance-none rounded-full [&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-(--hue) [&::-moz-range-thumb]:shadow-[0_0_0_1px_rgb(0_0_0/0.4)] [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-(--hue) [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
          style={{ "--hue": `hsl(${color.h} 100% 50%)`, background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" } as React.CSSProperties}
        />
        <div className="relative">
          <CodeBox name="HEX" shown={hex} read={fromHex} onChange={setColor} onEnter={apply} />
          <button
            type="button" aria-label="Copy the HEX code" title={copied ? "Copied" : "Copy"} className="absolute bottom-0 right-1 top-0 my-auto flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-panel"
            onClick={() => void navigator.clipboard?.writeText(hex).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {})}
          >
            <span className={`${copied ? "icon-[lucide--check]" : "icon-[lucide--copy]"} h-4 w-4`} aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-x-2 gap-y-4">
          {FORMATS.map((f) => <CodeBox key={f.name} name={f.name} shown={f.write(color)} read={f.read} onChange={setColor} onEnter={apply} />)}
        </div>
        <div role="group" aria-label="Theme and basic colors" className="flex flex-wrap gap-1.5">
          {presets.map(([name, c]) => (
            <button key={name} type="button" title={name} aria-label={name} aria-pressed={c === hex} style={{ backgroundColor: c }} className="h-6 w-6 rounded border border-black/20 aria-pressed:ring-2 aria-pressed:ring-fg aria-pressed:ring-offset-1 dark:border-white/30" onClick={() => setColor(fromHex(c)!)} />
          ))}
        </div>
        <div className="flex items-center gap-3">
          <button type="button" className="btn" onClick={apply}>Apply</button>
          <button type="button" className="text-sm text-muted hover:underline" onClick={onClose}>Cancel</button>
          {onRemove && <button type="button" className="ml-auto text-sm text-accent hover:underline" onClick={onRemove}>Remove color</button>}
        </div>
      </div>
    </div>
  );
}

/** The color in one format. Typing a whole color moves the picker; leaving it half-typed puts it back. */
function CodeBox({ name, shown, read, onChange, onEnter }: { name: string; shown: string; read: (raw: string) => Hsv | null; onChange: (c: Hsv) => void; onEnter: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="relative block">
      <span className="absolute -top-2 left-2 z-10 bg-surface px-1 text-[11px] leading-4 text-muted">{name}</span>
      <input
        className="input text-center text-sm tabular-nums" spellCheck={false} autoComplete="off" value={draft ?? shown} aria-invalid={draft !== null && !read(draft)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          const c = read(e.target.value);
          if (c) onChange(c);
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          // Not the form around it.
          e.preventDefault();
          if (draft === null || read(draft)) onEnter();
        }}
      />
    </label>
  );
}
