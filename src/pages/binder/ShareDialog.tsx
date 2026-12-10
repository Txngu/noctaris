// Share a binder with a read-only link. Private by default; the owner chooses what visitors may see
// (prices and personal prices are hidden unless switched on). A new link stops the old one at once.
import { useEffect, useState } from "react";
import { LuCheck, LuCopy, LuExternalLink, LuLink2Off, LuLoaderCircle, LuLock, LuRefreshCw, LuShare2 } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { supabase } from "../../lib/supabase";
import { cn } from "../../lib/cn";
import { button } from "../../components/ui/Button";
import { CardImage } from "../../components/ui/CardImage";
import { SHARE_DEFAULTS, fetchShare, setShare, shareUrl, type ShareSettings, type ShareState } from "../../data/binder3";
import { Dialog, Switch } from "./ui";

const KEYS = ["description", "progress", "missing", "value", "prices", "manual"] as const;

export function ShareDialog({ binderId, name, color, preview, dirty, onClose }: { binderId: string; name: string; color: string; preview: (string | null)[]; dirty: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [st, setSt] = useState<ShareState | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    fetchShare(supabase, binderId).then(setSt).catch((e: Error) => setErr(/binder_shares|schema cache|does not exist/.test(e.message) ? t("bnd.needsUpdate") : t("bnd.shareError")));
  }, [binderId, t]);

  const settings: Required<ShareSettings> = { ...SHARE_DEFAULTS, ...(st?.settings ?? {}) };
  const act = async (key: string, enabled: boolean, s: ShareSettings | null, newLink = false) => {
    if (!supabase || busy) return;
    setBusy(key);
    setErr("");
    try {
      setSt(await setShare(supabase, binderId, enabled, s, newLink));
    } catch {
      setErr(t("bnd.shareError"));
    } finally {
      setBusy(null);
    }
  };
  const url = st?.token ? shareUrl(st.token) : "";
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); } catch {
      const i = document.getElementById("share-url") as HTMLInputElement | null; i?.select(); document.execCommand?.("copy");
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };

  return (
    <Dialog title={t("bnd.shareTitle")} onClose={onClose} wide>
      <div className="flex items-center gap-3">
        <span className="relative grid h-[72px] w-[54px] shrink-0 grid-cols-3 gap-px overflow-hidden rounded-r-[5px] rounded-l-[2px] p-1 shadow" style={{ background: color }}>
          {preview.slice(0, 9).map((src, i) => <CardImage key={i} src={src} alt="" fit="cover" className="aspect-[63/88] w-full rounded-[1px]" />)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[16px] font-bold">{name}</p>
          <p className={cn("mt-0.5 flex items-center gap-1.5 text-[13px]", st?.enabled ? "text-ok" : "text-muted")}>
            {st?.enabled ? <><LuShare2 className="size-4" />{t("bnd.shareOn")}</> : <><LuLock className="size-4" />{t("bnd.shareOff")}</>}
          </p>
        </div>
      </div>

      {err && <p role="alert" className="mt-3 rounded-[8px] bg-sale/10 px-3 py-2 text-[13px] text-sale">{err}</p>}
      {!st && !err && <div className="mt-4 h-24 animate-pulse rounded-[10px] bg-sunken" />}

      {st && (
        <>
          <fieldset className="mt-4 grid gap-2 text-[14px]">
            <legend className="mb-1 font-semibold">{t("bnd.shareWho")}</legend>
            <label className="flex items-start gap-2"><input type="radio" name="share" checked={!st.enabled} disabled={!!busy} onChange={() => void act("off", false, null)} className="mt-1 size-4 accent-[var(--color-brand)]" />
              <span><b>{t("bnd.sharePrivate")}</b><span className="block text-[12.5px] text-muted">{t("bnd.sharePrivateHint")}</span></span></label>
            <label className="flex items-start gap-2"><input type="radio" name="share" checked={st.enabled} disabled={!!busy} onChange={() => void act("on", true, settings)} className="mt-1 size-4 accent-[var(--color-brand)]" />
              <span><b>{t("bnd.shareLink")}</b><span className="block text-[12.5px] text-muted">{t("bnd.shareLinkHint")}</span></span></label>
          </fieldset>

          {st.enabled && st.token && (
            <div className="mt-4">
              <label htmlFor="share-url" className="text-[12.5px] font-semibold text-muted">{t("bnd.shareUrl")}</label>
              <div className="mt-1 flex gap-2">
                <input id="share-url" readOnly value={url} onFocus={(e) => e.target.select()} className="h-10 min-w-0 flex-1 rounded-[8px] border border-line bg-sunken px-2.5 font-mono text-[12px]" />
                <button onClick={() => void copy()} className={button({ size: "sm" })}>{copied ? <LuCheck className="size-4" /> : <LuCopy className="size-4" />}{copied ? t("bnd.copied") : t("bnd.copy")}</button>
              </div>
              <p role="status" className="sr-only">{copied ? t("bnd.copied") : ""}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a href={url} target="_blank" rel="noopener noreferrer" className={button({ variant: "outline", size: "sm" })}><LuExternalLink className="size-4" />{t("bnd.sharePreview")}</a>
                {confirmNew ? (
                  <span className="flex flex-wrap items-center gap-2 text-[12.5px]">{t("bnd.shareNewConfirm")}
                    <button onClick={() => { setConfirmNew(false); void act("new", true, null, true); }} className={button({ variant: "outline", size: "sm" })}>{busy === "new" ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuRefreshCw className="size-4" />}{t("bnd.shareNew")}</button>
                    <button onClick={() => setConfirmNew(false)} className="font-semibold text-muted hover:underline">{t("bnd.cancel")}</button></span>
                ) : (
                  <button onClick={() => setConfirmNew(true)} className={button({ variant: "outline", size: "sm" })}><LuRefreshCw className="size-4" />{t("bnd.shareNew")}</button>
                )}
                <button onClick={() => void act("off", false, null)} className={cn(button({ variant: "outline", size: "sm" }), "text-sale")}><LuLink2Off className="size-4" />{t("bnd.shareDisable")}</button>
              </div>
              {dirty && <p className="mt-2 text-[12.5px] text-low">{t("bnd.shareUnsaved")}</p>}
            </div>
          )}

          <div className="mt-4 border-t border-line pt-3">
            <p className="font-semibold">{t("bnd.shareShows")}</p>
            <p className="text-[12.5px] text-muted">{t("bnd.shareShowsHint")}</p>
            <div className="mt-2 grid gap-1">
              {KEYS.map((k) => (
                <Switch key={k} checked={settings[k]} disabled={!!busy} onChange={(v) => void act(`s-${k}`, st.enabled, { ...settings, [k]: v })} label={t(`bnd.shareOpt.${k}`)} />
              ))}
            </div>
          </div>
        </>
      )}
    </Dialog>
  );
}
