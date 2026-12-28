/** Color conversions for the color picker. Hue is 0–360; everything else is 0–1, except RGB (0–255). */
export type Hsv = { h: number; s: number; v: number };
type Triple = [number, number, number];

const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n));
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function hsvToRgb({ h, s, v }: Hsv): Triple {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}

export function rgbToHsv([r, g, b]: Triple): Hsv {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max ? d / max : 0, v: max / 255 };
}

export const toHex = (c: Hsv) => `#${hsvToRgb(c).map((n) => n.toString(16).padStart(2, "0")).join("")}`;

export function fromHex(raw: string): Hsv | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw.trim())?.[1];
  if (!m) return null;
  const full = m.length === 3 ? [...m].map((c) => c + c).join("") : m;
  return rgbToHsv([0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Triple);
}

/** Exactly `count` numbers out of "235, 64, 52" or "4°, 78%, 92%", or null. */
function numbers(raw: string, count: number): number[] | null {
  if (!/^[\d\s.,%°()a-z]*$/i.test(raw)) return null;
  const found = (raw.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  return found.length === count ? found : null;
}

/** The boxes under the picker: how each writes a color, and reads one typed in. */
export const FORMATS: { name: string; write: (c: Hsv) => string; read: (raw: string) => Hsv | null }[] = [
  {
    name: "RGB",
    write: (c) => hsvToRgb(c).join(", "),
    read: (raw) => {
      const n = numbers(raw, 3);
      return n && rgbToHsv(n.map((x) => clamp(Math.round(x), 255)) as Triple);
    },
  },
  {
    name: "CMYK",
    write: (c) => {
      const [r, g, b] = hsvToRgb(c).map((n) => n / 255) as Triple;
      const top = Math.max(r, g, b);
      return [...[r, g, b].map((n) => (top ? (top - n) / top : 0)), 1 - top].map(pct).join(", ");
    },
    read: (raw) => {
      const n = numbers(raw, 4)?.map((x) => clamp(x / 100));
      return n ? rgbToHsv(n.slice(0, 3).map((x) => Math.round(255 * (1 - x) * (1 - n[3]!))) as Triple) : null;
    },
  },
  {
    name: "HSV",
    write: ({ h, s, v }) => `${Math.round(h)}°, ${pct(s)}, ${pct(v)}`,
    read: (raw) => {
      const n = numbers(raw, 3);
      return n && { h: clamp(n[0]!, 360), s: clamp(n[1]! / 100), v: clamp(n[2]! / 100) };
    },
  },
  {
    name: "HSL",
    write: ({ h, s, v }) => {
      const l = v * (1 - s / 2);
      return `${Math.round(h)}°, ${pct(l > 0 && l < 1 ? (v - l) / Math.min(l, 1 - l) : 0)}, ${pct(l)}`;
    },
    read: (raw) => {
      const n = numbers(raw, 3);
      if (!n) return null;
      const l = clamp(n[2]! / 100), v = l + clamp(n[1]! / 100) * Math.min(l, 1 - l);
      return { h: clamp(n[0]!, 360), s: v ? 2 * (1 - l / v) : 0, v };
    },
  },
];
