/** Colour contrast, as WCAG 2 counts it, for the accent colour a visitor picks. */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const INK: Rgb = { r: 10, g: 26, b: 42 }; // --on-accent in globals.css
const PAPER: Rgb = { r: 238, g: 252, b: 255 };

/** The surface where accent text has the least room in each theme, before its tint. */
const HARDEST_SURFACE: Record<"light" | "dark", Rgb> = {
  light: { r: 208, g: 224, b: 240 }, // --background
  dark: { r: 36, g: 53, b: 81 }, // --background-elevated
};

export function hexToRgb(hex: string): Rgb | null {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  const channel = (start: number) => parseInt(clean.slice(start, start + 2), 16);
  return { r: channel(0), g: channel(2), b: channel(4) };
}

function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

/** `top` laid over `under` at `amount`, 0 to 1. */
export function blend(top: Rgb, under: Rgb, amount: number): Rgb {
  return {
    r: top.r * amount + under.r * (1 - amount),
    g: top.g * amount + under.g * (1 - amount),
    b: top.b * amount + under.b * (1 - amount),
  };
}

export function luminance({ r, g, b }: Rgb): number {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** The accent, darkened or lightened only as far as its words need to be read. */
export function readableAccent(accent: Rgb, theme: "light" | "dark"): string {
  const surface = blend(accent, HARDEST_SURFACE[theme], 0.14);
  const target: Rgb = theme === "light" ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
  for (let step = 0; step < 50; step += 1) {
    const candidate = blend(target, accent, step / 50);
    if (contrastRatio(candidate, surface) >= 4.6) return rgbToHex(candidate);
  }
  return rgbToHex(target);
}

/** Dark or pale words for a solid block of the accent, whichever reads better. */
export function inkOnAccent(accent: Rgb): string {
  return rgbToHex(contrastRatio(INK, accent) >= contrastRatio(PAPER, accent) ? INK : PAPER);
}
