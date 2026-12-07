// Loads the active palette once and, during a preview, shows a small bar to compare palettes.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { LuPalette, LuX } from "react-icons/lu";
import { useI18n } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import { endPreview, fetchThemeIndex, loadPalettes, startPreview, type PaletteState, type ThemeIndex } from "./palette";
import { cn } from "../lib/cn";

const Ctx = createContext<{ state: PaletteState | null; index: ThemeIndex | null; preview: (id: string | null) => void }>({ state: null, index: null, preview: () => {} });
export const usePalette = () => useContext(Ctx);

export function PaletteProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PaletteState | null>(null);
  const [index, setIndex] = useState<ThemeIndex | null>(null);
  const reload = useCallback(() => { loadPalettes().then(setState).catch(() => undefined); }, []);
  useEffect(() => {
    reload();
    fetchThemeIndex().then(setIndex).catch(() => undefined);
  }, [reload]);
  const preview = useCallback((id: string | null) => {
    if (id) startPreview(id);
    else endPreview();
    // remove ?theme=… from the address so a reload keeps the choice made here
    const url = new URL(window.location.href);
    if (url.searchParams.has("theme")) { url.searchParams.delete("theme"); window.history.replaceState(null, "", url.toString()); }
    reload();
  }, [reload]);
  return (
    <Ctx.Provider value={{ state, index, preview }}>
      {children}
      {state?.preview && index && <PreviewBar />}
    </Ctx.Provider>
  );
}

/** Shown only while previewing: switch between palettes and light/dark, or go back to the live palette. */
function PreviewBar() {
  const { t } = useI18n();
  const { theme, toggle } = useTheme();
  const { state, index, preview } = usePalette();
  if (!state || !index) return null;
  return (
    <div role="region" aria-label={t("palette.previewBar")} className="fixed inset-x-2 bottom-2 z-[95] mx-auto flex max-w-[760px] flex-wrap items-center gap-2 rounded-[14px] border border-line bg-surface/95 p-2 text-[13px] text-ink shadow-pop backdrop-blur sm:bottom-4">
      <span className="flex items-center gap-1.5 px-1.5 font-bold"><LuPalette className="size-4 text-link" />{t("palette.preview")}</span>
      <div role="tablist" aria-label={t("palette.choose")} className="flex flex-wrap gap-1">
        {index.themes.map((x) => (
          <button key={x.id} role="tab" aria-selected={state.shown.id === x.id} onClick={() => preview(x.id)}
            className={cn("rounded-full border px-3 py-1 font-semibold", state.shown.id === x.id ? "border-brand bg-brand text-on-brand" : "border-line hover:border-brand")}>
            {x.name}{state.live?.id === x.id ? ` · ${t("palette.live")}` : ""}
          </button>
        ))}
      </div>
      <button onClick={toggle} className="rounded-full border border-line px-3 py-1 font-semibold hover:border-brand">{theme === "dark" ? t("palette.showLight") : t("palette.showDark")}</button>
      <button onClick={() => preview(null)} className="ml-auto flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold text-muted hover:bg-sunken hover:text-ink"><LuX className="size-4" />{t("palette.end")}</button>
    </div>
  );
}
