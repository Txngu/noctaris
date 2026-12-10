// Binder colour: presets plus any colour (spectrum with hue / saturation / brightness, HEX and RGB fields).
// Drawn in a layer on top of the page (portal) next to the colour button, kept inside the screen, works with touch.
// The binder shows the colour live while choosing; it is stored only on "Apply" (or a preset click).
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LuCheck, LuLoaderCircle, LuRotateCcw, LuX } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/cn";
import { COLORS, type BinderColor, type PresetColor } from "../../data/binder3";

type HSV = { h: number; s: number; v: number };
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (r: number, g: number, b: number) => `#${[r, g, b].map((x) => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
function rgbToHsv(r: number, g: number, b: number): HSV {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  let h = 0;
  if (d) h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { h: ((h * 60) + 360) % 360, s: max ? d / max : 0, v: max };
}
function hsvToRgb({ h, s, v }: HSV): [number, number, number] {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
/** Readable text on a colour (for the preview chip). */
export const inkOn = (hex: string) => { const c = hexToRgb(hex); if (!c) return "#fff"; const [r, g, b] = c; return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "#111" : "#fff"; };

/** Resolve a preset's CSS value (some are CSS variables) to #RRGGBB for the editor. */
function presetHex(c: PresetColor) {
  const v = COLORS[c];
  if (v.startsWith("#")) return v.toUpperCase();
  const el = document.createElement("span");
  el.style.color = v;
  document.body.appendChild(el);
  const rgb = getComputedStyle(el).color.match(/\d+/g)?.map(Number) ?? [40, 20, 50];
  el.remove();
  return rgbToHex(rgb[0], rgb[1], rgb[2]);
}

export function ColorPicker({ anchor, value, preset, busy, onPick, onPreview, onClose }: {
  anchor: React.RefObject<HTMLDivElement | null>; value: string; preset: PresetColor | null; busy: boolean;
  onPick: (c: BinderColor) => Promise<boolean>; onPreview: (css: string | null) => void; onClose: () => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const start = value.startsWith("#") ? value.toUpperCase() : preset ? presetHex(preset) : "#3B2A4A";
  const [hsv, setHsv] = useState<HSV>(() => { const c = hexToRgb(start) ?? [59, 42, 74]; return rgbToHsv(...c); });
  const [hexIn, setHexIn] = useState(start);
  const rgb = hsvToRgb(hsv).map(Math.round) as [number, number, number];
  const hex = rgbToHex(...rgb);
  const [touched, setTouched] = useState(false);
  const close = useCallback(() => { onPreview(null); onClose(); }, [onClose, onPreview]);

  useEffect(() => { if (touched) onPreview(hex); }, [hex, touched, onPreview]);
  useEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const w = Math.min(300, window.innerWidth - 16), h = ref.current?.offsetHeight || 440, gap = 8;
      const wide = window.innerWidth >= 1024;
      let left = wide ? r.right + gap : r.left;
      let top = wide ? r.top : r.bottom + gap;
      left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
      top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
      setPos({ top, left });
    };
    place();
    const raf = requestAnimationFrame(place); // again once its real height is known
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [anchor]);
  useEffect(() => {
    const onDown = (e: PointerEvent) => { const n = e.target as Node; if (!ref.current?.contains(n) && !anchor.current?.contains(n)) close(); };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [anchor, close]);

  const set = (next: HSV) => { setHsv(next); setTouched(true); setHexIn(rgbToHex(...(hsvToRgb(next).map(Math.round) as [number, number, number]))); };
  // Pointer dragging on the saturation/brightness field and the hue bar (mouse, pen and touch).
  const drag = (kind: "sv" | "hue") => (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const at = (ev: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      const x = clamp((ev.clientX - r.left) / r.width), y = clamp((ev.clientY - r.top) / r.height);
      set(kind === "sv" ? { ...hsvRef.current, s: x, v: 1 - y } : { ...hsvRef.current, h: x * 359.9 });
    };
    at(e);
    const move = (ev: PointerEvent) => at(ev);
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const key = (kind: "sv" | "hue") => (e: React.KeyboardEvent) => {
    const st = e.shiftKey ? 0.1 : 0.02;
    const k = e.key;
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(k)) return;
    e.preventDefault();
    if (kind === "hue") set({ ...hsv, h: (hsv.h + (k === "ArrowRight" || k === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 15 : 3) + 360) % 360 });
    else set({ ...hsv, s: clamp(hsv.s + (k === "ArrowRight" ? st : k === "ArrowLeft" ? -st : 0)), v: clamp(hsv.v + (k === "ArrowUp" ? st : k === "ArrowDown" ? -st : 0)) });
  };
  const setRgb = (i: number, v: string) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    const c = [...rgb] as [number, number, number];
    c[i] = clamp(Math.round(n), 0, 255);
    set(rgbToHsv(...c));
  };
  const apply = async (c: BinderColor) => { if (await onPick(c)) close(); };

  if (!pos) return null;
  return createPortal(
    <div ref={ref} role="dialog" aria-label={t("bnd.color")} style={{ top: pos.top, left: pos.left }}
      className="fixed z-[95] w-[min(300px,calc(100vw-16px))] rounded-[12px] border border-white/15 bg-night-3 p-3 text-white shadow-[0_18px_40px_-10px_rgba(0,0,0,.6)]">
      <div className="mb-2 flex items-center justify-between text-[12.5px] font-semibold text-white/80">
        {t("bnd.color")}
        <span className="flex items-center gap-1">{busy && <LuLoaderCircle className="size-3.5 animate-spin" aria-label={t("bnd.saving")} />}
          <button onClick={close} aria-label={t("bnd.close")} className="grid size-7 place-items-center rounded-full hover:bg-white/10"><LuX className="size-4" /></button></span>
      </div>
      <div className="grid grid-cols-9 gap-1.5">
        {(Object.keys(COLORS) as PresetColor[]).map((c) => (
          <button key={c} onClick={() => void apply(c)} disabled={busy} title={t(`bnd.colors.${c}`)} aria-label={t(`bnd.colors.${c}`)} aria-pressed={preset === c}
            className={cn("grid aspect-square place-items-center rounded-full ring-1 ring-white/25 transition hover:scale-110 disabled:cursor-wait", preset === c && "ring-[3px] ring-accent")} style={{ background: COLORS[c] }}>
            {preset === c && <LuCheck className="size-3.5 text-white drop-shadow" />}
          </button>
        ))}
      </div>
      <p className="mb-1.5 mt-3 text-[11.5px] font-semibold uppercase tracking-wide text-white/50">{t("bnd.customColor")}</p>
      <div role="slider" tabIndex={0} aria-label={t("bnd.colorSV")} aria-valuetext={hex} onPointerDown={drag("sv")} onKeyDown={key("sv")}
        className="relative h-[140px] cursor-crosshair touch-none select-none rounded-[8px] focus-visible:ring-2 focus-visible:ring-brand"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))` }}>
        <span className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div role="slider" tabIndex={0} aria-label={t("bnd.colorHue")} aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(hsv.h)} onPointerDown={drag("hue")} onKeyDown={key("hue")}
        className="relative mt-2.5 h-4 cursor-pointer touch-none select-none rounded-full focus-visible:ring-2 focus-visible:ring-brand"
        style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}>
        <span className="pointer-events-none absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="mt-3 grid gap-1.5 text-[11px] text-white/55" style={{ gridTemplateColumns: "1.5fr 1fr 1fr 1fr" }}>
        <label>HEX<input value={hexIn} maxLength={7} onChange={(e) => { setHexIn(e.target.value); const c = hexToRgb(e.target.value); if (c) set(rgbToHsv(...c)); }}
          aria-invalid={!hexToRgb(hexIn)} className="mt-0.5 h-8 w-full rounded-[6px] border border-white/15 bg-night px-1.5 font-mono text-[12.5px] uppercase text-white aria-[invalid=true]:border-sale-soft" /></label>
        {(["R", "G", "B"] as const).map((l, i) => (
          <label key={l}>{l}<input type="number" min={0} max={255} value={rgb[i]} onChange={(e) => setRgb(i, e.target.value)} className="mt-0.5 h-8 w-full rounded-[6px] border border-white/15 bg-night px-1 text-[12.5px] tabular-nums text-white" /></label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="h-9 flex-1 rounded-[7px] ring-1 ring-white/20" style={{ background: hex, color: inkOn(hex) }}><span className="grid h-full place-items-center text-[12px] font-semibold">{hex}</span></span>
        <button disabled={busy || !touched} onClick={() => void apply(hex as BinderColor)} className="h-9 rounded-[7px] bg-brand px-3 text-[13px] font-semibold text-on-brand hover:bg-brand-hover disabled:opacity-40">{t("bnd.apply")}</button>
      </div>
      <button onClick={() => void apply("theme")} disabled={busy} className="mt-2 flex items-center gap-1.5 text-[12px] font-semibold text-white/70 hover:text-white"><LuRotateCcw className="size-3.5" />{t("bnd.colorReset")}</button>
      <p className="mt-1.5 text-[11.5px] text-white/50">{t("bnd.colorAuto")}</p>
    </div>,
    document.body,
  );
}
