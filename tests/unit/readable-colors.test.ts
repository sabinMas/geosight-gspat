import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { blend, contrastRatio, hexToRgb, inkOnAccent, readableAccent, type Rgb } from "@/lib/contrast";

const SRC = path.join(process.cwd(), "src");
const css = readFileSync(path.join(SRC, "app/globals.css"), "utf8");

type Tokens = Record<string, string>;
type Colour = Rgb & { a: number };

function tokensIn(selector: string): Tokens {
  const start = css.indexOf(`\n${selector} {`);
  if (start < 0) throw new Error(`No ${selector} block in globals.css`);
  const block = css.slice(start, css.indexOf("\n}", start)).replace(/\/\*[\s\S]*?\*\//g, "");
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const light = tokensIn(":root");
const themes: Record<"light" | "dark", Tokens> = {
  light,
  dark: { ...light, ...tokensIn('html[data-theme="dark"]') },
};

function colour(tokens: Tokens, name: string): Colour {
  let value = tokens[name];
  for (let hops = 0; value?.startsWith("var("); hops += 1) {
    if (hops > 5) throw new Error(`${name} goes round in circles`);
    const [, next, fallback] = value.match(/^var\((--[\w-]+)(?:,\s*(.+))?\)$/) ?? [];
    value = tokens[next] ?? fallback;
  }
  const hex = value ? hexToRgb(value) : null;
  if (hex && value.startsWith("#")) return { ...hex, a: 1 };
  const parts = value?.match(/^rgba?\(([^)]+)\)$/)?.[1].split(",").map(Number);
  if (!parts || parts.some(Number.isNaN)) throw new Error(`${name} isn't a plain colour: ${value}`);
  return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
}

const BLACK: Colour = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: Colour = { r: 255, g: 255, b: 255, a: 1 };

/** Every surface words really sit on, worked out as the browser lays them down. */
function surfaces(tokens: Tokens): Array<[string, Colour]> {
  const get = (name: string) => colour(tokens, name);
  const lay = (top: string, under: Colour): Colour => ({ ...blend(get(top), under, get(top).a), a: 1 });
  const found: Array<[string, Colour]> = [];
  const add = (name: string, base: Colour) => {
    found.push([name, base]);
    for (const tint of ["--accent-soft", "--surface-soft", "--surface-raised"]) {
      found.push([`${tint} on ${name}`, lay(tint, base)]);
    }
  };
  for (const page of ["--background", "--background-alt", "--background-elevated"]) {
    add(page, get(page));
    add(`panel on ${page}`, lay("--surface-panel", get(page)));
  }
  // Over the map anything can be underneath, from snow to black lava.
  for (const [name, ground] of [["dark imagery", BLACK], ["bright imagery", WHITE]] as const) {
    for (const panel of ["--surface-panel", "--surface-overlay", "--surface-overlay-light"]) {
      add(`${panel} over ${name}`, lay(panel, ground));
    }
  }
  return found;
}

describe.each(["light", "dark"] as const)("colours people read in the %s theme", (theme) => {
  const tokens = themes[theme];
  let places: Array<[string, Colour]> = [];
  beforeAll(() => {
    places = surfaces(tokens);
  });

  function tooFaint(name: string, needed: number, where: typeof places = places) {
    return where
      .map(([place, under]) => [place, contrastRatio(colour(tokens, name), under)] as const)
      .filter(([, ratio]) => ratio < needed)
      .map(([place, ratio]) => `${name} on ${place}: ${ratio.toFixed(2)}`);
  }

  it.each(["--foreground", "--muted-foreground", "--accent-text", "--accent-foreground"])(
    "%s reads at 4.5:1 on every surface, over any map imagery",
    (name) => {
      expect(tooFaint(name, 4.5)).toEqual([]);
    },
  );

  it.each(["--ring", "--border-control"])("%s shows at 3:1 on every surface", (name) => {
    expect(tooFaint(name, 3)).toEqual([]);
  });

  it("keeps words readable on a solid accent button", () => {
    expect(contrastRatio(colour(tokens, "--on-accent"), colour(tokens, "--accent"))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["warning", "danger"])("keeps %s words readable on their own tint", (kind) => {
    const soft = colour(tokens, `--${kind}-soft`);
    const tinted = places.map(
      ([place, under]) => [`${kind} tint on ${place}`, { ...blend(soft, under, soft.a), a: 1 }] as [string, Colour],
    );
    expect(tooFaint(`--${kind}-foreground`, 4.5, tinted)).toEqual([]);
  });

  it("gives warnings that float over the map a solid base", () => {
    const base = colour(tokens, "--warning-solid");
    expect(base.a).toBe(1);
    expect(contrastRatio(colour(tokens, "--warning-foreground"), base)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the accent colours in Settings", () => {
  const settings = readFileSync(path.join(SRC, "components/Shell/SettingsPanel.tsx"), "utf8");
  const presets = [...settings.matchAll(/label: "(\w+)",\s+hex: "(#[0-9a-f]{6})"/g)].map((m) => [m[1], m[2]]);

  it("finds them", () => expect(presets.length).toBeGreaterThanOrEqual(7));

  it.each(presets)("%s stays readable as words, outlines and buttons", (_label, hex) => {
    const accent = hexToRgb(hex) as Rgb;
    expect(contrastRatio(hexToRgb(inkOnAccent(accent)) as Rgb, accent)).toBeGreaterThanOrEqual(4.5);
    for (const theme of ["light", "dark"] as const) {
      const words = hexToRgb(readableAccent(accent, theme)) as Rgb;
      for (const page of ["--background", "--background-alt", "--background-elevated"]) {
        const under = colour(themes[theme], page);
        expect(contrastRatio(words, under)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(words, blend(accent, under, 0.14))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("how the screens use the colours", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => [file, readFileSync(path.join(SRC, file), "utf8")] as const);
  const linesMatching = (pattern: RegExp, skip?: RegExp) =>
    files.flatMap(([file, text]) =>
      text
        .split("\n")
        .map((line, index) => [line, `${file}:${index + 1}`] as const)
        .filter(([line]) => pattern.test(line) && !skip?.test(line))
        .map(([, place]) => place),
    );

  it("never sets words in the bright fill colour", () => {
    expect(linesMatching(/text-\[(color:)?var\(--accent\)\]|\bcolor: "var\(--accent\)"/)).toEqual([]);
  });

  it("never puts tint words on a solid accent fill", () => {
    expect(
      linesMatching(/(^|["\s])bg-\[var\(--accent\)\][^"]*text-(white|\[var\(--accent-foreground\)\])/),
    ).toEqual([]);
  });

  it("never uses a gradient as a background colour, which leaves a panel see-through", () => {
    const gradients = Object.keys(light).filter((name) => light[name].includes("gradient("));
    const misused = gradients.flatMap((name) =>
      linesMatching(new RegExp(`bg-\\[(color:)?var\\(${name}\\)\\]`)).map((place) => `${name} in ${place}`),
    );
    expect(misused).toEqual([]);
  });

  it("gives the short messages over the map a solid base, never a tint", () => {
    const workspace = files.find(([file]) => file.endsWith("ExploreWorkspace.tsx"))![1];
    const notices = workspace.slice(workspace.indexOf("{workspaceNotice ? ("), workspace.indexOf("<KeyboardShortcuts"));
    const pairs = [...notices.matchAll(/bg-\[var\((--[\w-]+)\)\][^"]*text-\[var\((--[\w-]+)\)\]/g)].map((m) => [m[1], m[2]]);
    expect(pairs).toHaveLength([...notices.matchAll(/bg-\[/g)].length);
    expect(pairs.length).toBeGreaterThanOrEqual(2);
    for (const [base, words] of pairs) {
      for (const tokens of Object.values(themes)) {
        const ground = colour(tokens, base);
        expect([base, ground.a]).toEqual([base, 1]);
        expect(contrastRatio(colour(tokens, words), ground)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("only names colours that exist", () => {
    const known = new Set([
      ...Object.keys(light),
      ...[...css.matchAll(/(--[\w-]+):/g)].map((m) => m[1]),
      // Set from code or by next/font, not in globals.css.
      "--accent-on-light",
      "--accent-on-dark",
      "--font-geist",
      "--font-jetbrains-mono",
    ]);
    const unknown = files.flatMap(([file, text]) =>
      [...text.matchAll(/var\((--[\w-]+)/g)].filter((m) => !known.has(m[1])).map((m) => `${m[1]} in ${file}`),
    );
    expect(unknown).toEqual([]);
  });

  it("keeps the phone's words at 12 px or more", () => {
    const small = linesMatching(/text-\[(\d|1[01])(\.\d+)?px\]/);
    const phone = /^components[\\/](Mobile|Landing|Demo|Discoveries)[\\/]|MapLibreMap|GlobeLidarPanel|OfflineAreaSaver|^app[\\/]/;
    expect(small.filter((place) => phone.test(place))).toEqual([]);
  });
});
