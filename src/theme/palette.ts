// Colour themes ("palettes"): Holo Vault, Collector's Plum, Soft Lavender – and any later file in public/themes.
// The live palette is public/themes/active-theme.json (replace that file in GitHub to switch).
// Preview for comparing: add ?theme=collectors-plum to the address – only that browser changes, the live site does not.
// Every file is checked; an invalid file is ignored and the last working palette stays.
import schema from "../../public/themes/schema.json";
import builtIn from "../../public/themes/noctaris-brand.json";

export type Palette = {
  id: string; name: string; personality?: string; version?: number;
  base: Record<"primary" | "light" | "dark" | "accent", string>;
  palette?: Record<string, string>;
  foil?: string[];
  light: Record<string, string>;
  dark: Record<string, string>;
};
export type ThemeIndex = { default: string; themes: { id: string; name: string; file: string }[] };

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const ID = /^[a-z0-9-]{1,40}$/;
export const REQUIRED_TOKENS: string[] = schema.tokens;

/** Same rules as scripts/validate-themes.mjs (run before every deploy). */
export function validatePalette(x: unknown): { ok: true; palette: Palette } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const t = x as Partial<Palette> | null;
  if (!t || typeof t !== "object") return { ok: false, errors: ["The file is not a JSON object."] };
  if (typeof t.id !== "string" || !ID.test(t.id)) errors.push('"id" is missing or not lower-case-with-dashes.');
  if (typeof t.name !== "string" || !t.name.trim() || t.name.length > 60) errors.push('"name" is missing.');
  for (const k of schema.base) {
    const v = t.base?.[k as keyof Palette["base"]];
    if (typeof v !== "string" || !HEX.test(v)) errors.push(`base.${k}: "${v ?? ""}" is not a HEX colour.`);
  }
  for (const mode of ["light", "dark"] as const) {
    const m = t[mode];
    if (!m || typeof m !== "object") { errors.push(`"${mode}" is missing.`); continue; }
    for (const k of REQUIRED_TOKENS) if (typeof m[k] !== "string" || !HEX.test(m[k])) errors.push(`${mode}.${k}: ${m[k] == null ? "missing" : `"${m[k]}" is not a HEX colour`}.`);
    for (const k of Object.keys(m)) if (!REQUIRED_TOKENS.includes(k)) errors.push(`${mode}.${k}: unknown token.`);
  }
  for (const [k, v] of Object.entries(t.palette ?? {})) if (!ID.test(k) || typeof v !== "string" || !HEX.test(v)) errors.push(`palette.${k}: "${v}" is not a HEX colour.`);
  if (t.foil != null && (!Array.isArray(t.foil) || t.foil.length < 2 || t.foil.length > 6 || t.foil.some((c) => typeof c !== "string" || !HEX.test(c)))) errors.push('"foil" must be 2–6 HEX colours.');
  return errors.length ? { ok: false, errors } : { ok: true, palette: t as Palette };
}

/** CSS variables for one palette: light values on :root, dark values on .dark. */
export function paletteCss(p: Palette): string {
  const vars = (m: Record<string, string>) => REQUIRED_TOKENS.map((k) => `--t-${k}:${m[k]};`).join("");
  const foil = p.foil ?? [p.light.night, p.base.primary, p.light["special-rarity"], p.base.light];
  const extra =
    Object.entries(p.palette ?? {}).map(([k, v]) => `--pal-${k}:${v};`).join("") +
    `--t-foil:linear-gradient(120deg,${foil.map((c, i) => `${c} ${Math.round((i / (foil.length - 1)) * 100)}%`).join(",")});`;
  // "html:root" / "html.dark" beat the built-in fallback in index.css whatever order the stylesheets load in.
  return `html:root{${vars(p.light)}${extra}}html.dark{${vars(p.dark)}}`;
}

const CACHE = "noc-palette-v1"; // last working live palette (used before the file has loaded)
const PREVIEW = "noc-palette-preview"; // id of a preview palette, only for this browser tab

function inject(css: string, id: string) {
  let el = document.getElementById("noc-palette") as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = "noc-palette";
    document.head.appendChild(el);
  }
  el.textContent = css;
  document.documentElement.dataset.palette = id;
}

export function applyPalette(p: Palette) {
  inject(paletteCss(p), p.id);
}

async function fetchJson(file: string) {
  const res = await fetch(`${import.meta.env.BASE_URL}themes/${file}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json();
}

export async function fetchThemeIndex(): Promise<ThemeIndex> {
  return fetchJson("index.json");
}
export async function fetchPaletteFile(file: string) {
  return validatePalette(await fetchJson(file));
}

/** Preview id from ?theme=… (kept for this tab) or null. "?theme=live" ends the preview. */
export function previewId(): string | null {
  try {
    const q = new URLSearchParams(window.location.search);
    const h = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
    const v = q.get("theme") ?? h.get("theme");
    if (v === "live" || v === "") sessionStorage.removeItem(PREVIEW);
    else if (v && ID.test(v)) sessionStorage.setItem(PREVIEW, v);
    return sessionStorage.getItem(PREVIEW);
  } catch {
    return null;
  }
}
export function endPreview() {
  try { sessionStorage.removeItem(PREVIEW); } catch { /* ignore */ }
}
export function startPreview(id: string) {
  try { sessionStorage.setItem(PREVIEW, id); } catch { /* ignore */ }
}

export type PaletteState = { live: Palette | null; shown: Palette; preview: boolean; liveError: string[] | null };

/** Load the live palette (and a preview if one is chosen). Never throws: falls back to the last working palette. */
export async function loadPalettes(): Promise<PaletteState> {
  let live: Palette | null = null;
  let liveError: string[] | null = null;
  try {
    const r = await fetchPaletteFile("active-theme.json");
    if (r.ok) live = r.palette;
    else liveError = r.errors;
  } catch (e) {
    liveError = [String((e as Error).message)];
  }
  if (live) {
    try { localStorage.setItem(CACHE, JSON.stringify({ id: live.id, css: paletteCss(live) })); } catch { /* ignore */ }
  } else {
    if (liveError) console.warn("[theme] active-theme.json ignored:", liveError);
    try {
      const c = JSON.parse(localStorage.getItem(CACHE) ?? "null") as { id: string; css: string } | null;
      if (c) inject(c.css, c.id); // last working palette
    } catch { /* ignore */ }
  }
  const fallback = live ?? (validatePalette(builtIn).ok ? (builtIn as Palette) : null)!;
  const pid = previewId();
  if (pid) {
    try {
      const idx = await fetchThemeIndex();
      const entry = idx.themes.find((x) => x.id === pid);
      const r = entry ? await fetchPaletteFile(entry.file) : null;
      if (r?.ok) {
        applyPalette(r.palette);
        try { sessionStorage.setItem(`${PREVIEW}-css`, paletteCss(r.palette)); } catch { /* ignore */ }
        return { live, shown: r.palette, preview: true, liveError };
      }
    } catch { /* fall through to live */ }
    endPreview();
  }
  try { sessionStorage.removeItem(`${PREVIEW}-css`); } catch { /* ignore */ }
  if (live) applyPalette(live);
  return { live, shown: live ?? fallback, preview: false, liveError };
}

// ─── Mixing palettes (Admin → Design) ───────────────────────────────────────
/** Tokens that make up the "purple" (brand) and the "orange" (accent) of a palette. */
export const PURPLE_TOKENS = ["primary", "primary-light", "primary-dark", "link", "tint", "tint-text", "topbar", "special-rarity", "on-primary"];
export const ORANGE_TOKENS = ["accent", "accent-hover", "on-accent", "legendary-highlight"];
export type MixChoice = { base: Palette; purple: Palette; orange: Palette };

/** A new palette: day and night each take a base palette, with the purple and the orange from any palette. */
export function mixPalettes(name: string, day: MixChoice, night: MixChoice): Palette {
  const part = (c: MixChoice, mode: "light" | "dark") => {
    const t = { ...c.base[mode] };
    for (const k of PURPLE_TOKENS) t[k] = c.purple[mode][k];
    for (const k of ORANGE_TOKENS) t[k] = c.orange[mode][k];
    if (c.orange.id !== c.base.id) t["on-accent"] = c.base[mode]["primary-dark"]; // dark text on the orange, in the base's own dark colour
    return t;
  };
  const id = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "my-mix";
  return {
    id, name: name.trim() || "My mix", version: 1,
    personality: `Day: ${day.base.name} (purple ${day.purple.name}, orange ${day.orange.name}). Night: ${night.base.name} (purple ${night.purple.name}, orange ${night.orange.name}).`,
    base: { primary: day.purple.base.primary, light: day.base.base.light, dark: night.base.base.dark, accent: day.orange.base.accent },
    foil: day.purple.foil ?? day.base.foil,
    light: part(day, "light"),
    dark: part(night, "dark"),
  };
}

/** WCAG contrast ratio of two HEX colours. */
export function contrast(a: string, b: string) {
  const lum = (h: string) => {
    let x = h.replace("#", "");
    if (x.length === 3) x = x.split("").map((c) => c + c).join("");
    const [r, g, bl] = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Show a palette in this browser tab only (used by the mixer preview). */
export function previewPaletteHere(p: Palette) {
  applyPalette(p);
  try { sessionStorage.setItem("noc-palette-preview-css", paletteCss(p)); } catch { /* ignore */ }
}
