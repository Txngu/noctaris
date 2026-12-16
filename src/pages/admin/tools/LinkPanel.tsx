import { fillSet } from "../../../shared/cardcorpus.mjs";
import { useEffect, useMemo, useState } from "react";
import { LuCheck, LuLink, LuUnlink, LuLoaderCircle, LuRefreshCw, LuSearch, LuFlag, LuTriangleAlert, LuWand } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { CardImage } from "../../../components/ui/CardImage";
import { cn } from "../../../lib/cn";
import { usePokedex } from "../../../data/pokedex";
import { displaySetName } from "../../../lib/displayName";
import {
  applyCorrections, cardEnglishName, correctSetEverywhere, saveAlias, diagnose, findReference, langName, loadReferences, setReference, usesJapaneseReference, LEVEL_LABEL, linkProduct, loadLinkSets, reportMissing, searchCatalogue, STATE_LABEL, unlinkProduct,
  type Correction, type Diagnosis, type FieldCheck, type LinkCard, type LinkContext, type LinkProduct, type LinkSet, type State, type Suggestion,
} from "../../../data/cardLink";

let setsCache: Promise<LinkSet[]> | null = null;
/** Card database sets, loaded once per admin session. */
export function useLinkContext(): LinkContext | null {
  const dex = usePokedex();
  const [sets, setSets] = useState<LinkSet[] | null>(null);
  useEffect(() => {
    if (!supabase) return;
    setsCache ??= loadLinkSets(supabase).catch((e) => { setsCache = null; throw e; });
    let alive = true;
    setsCache.then((s) => alive && setSets(s)).catch(() => alive && setSets([]));
    return () => { alive = false; };
  }, []);
  return useMemo(() => (supabase && sets ? { db: supabase, sets, dex, cache: new Map() } : null), [sets, dex]);
}

export const STATE_TONE: Record<State, string> = {
  linked: "bg-ok/15 text-ok", wrong: "bg-sale/10 text-sale", auto: "bg-ok/15 text-ok", confirm: "bg-brand/10 text-link", conflict: "bg-sale/10 text-sale", multiple: "bg-brand/10 text-link",
  notfound: "bg-sale/10 text-sale", noset: "bg-sale/10 text-sale", missing: "bg-sale/10 text-sale", nocatalogue: "bg-sunken text-muted",
};
export const StateBadge = ({ s }: { s: State }) => <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-bold", STATE_TONE[s])}>{STATE_LABEL[s]}</span>;

const FIELD_TONE: Record<FieldCheck["state"], string> = { same: "text-ok", equivalent: "text-ok", differs: "text-sale font-semibold", missing: "text-sale", info: "text-muted" };
const FIELD_NOTE: Record<FieldCheck["state"], string> = { same: "same", equivalent: "same (other notation)", differs: "different", missing: "missing", info: "info only" };

function Compare({ s }: { s: Suggestion }) {
  return (
    <table className="w-full text-[12.5px]">
      <thead><tr className="text-left text-[11px] uppercase tracking-wide text-faint"><th className="py-1 pr-2">Field</th><th className="py-1 pr-2">Product</th><th className="py-1 pr-2">Card database</th><th className="py-1">Check</th></tr></thead>
      <tbody>
        {s.fields.map((f) => (
          <tr key={f.field} className={cn("border-t border-line", f.blocking && "bg-sale/5")}>
            <td className="py-1 pr-2 text-muted">{f.field}</td>
            <td className="py-1 pr-2">{f.product}</td>
            <td className="py-1 pr-2">{f.card}</td>
            <td className={cn("py-1", FIELD_TONE[f.state])}>{FIELD_NOTE[f.state]}{f.blocking ? " · blocks the link" : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SuggestionCard({ s, busy, onLink }: { s: Suggestion; busy: boolean; onLink?: (c: LinkCard) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-[10px] border border-line bg-surface p-2.5">
      <div className="flex gap-3">
        <a href={s.card.image_large ?? s.card.image_small ?? undefined} target="_blank" rel="noreferrer" className="block w-[74px] shrink-0">
          <CardImage src={s.card.image_small} alt={cardEnglishName(s.card)} label={`#${s.card.number}`} className="aspect-[63/88] w-[74px] rounded-[6px]" />
        </a>
        <div className="min-w-0 flex-1 text-[12.5px]">
          <b className="block text-[13.5px]">{cardEnglishName(s.card)}</b>
          <span className="block text-muted">{displaySetName(s.set)} · #{s.card.number} · {langName(s.set.lang)}{s.card.rarity ? ` · ${s.card.rarity}` : ""}</span>
          <span className={cn("mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold", s.level === "exact" ? "bg-ok/15 text-ok" : s.level === "otherLang" ? "bg-sunken text-muted" : "bg-brand/10 text-link")}>{LEVEL_LABEL[s.level]}</span>
          {s.matching.length > 0 && <span className="mt-1 block text-ok">Matches: {s.matching.join(", ")}</span>}
          {s.conflicting.length > 0 && <span className="block text-sale">Differs: {s.conflicting.join(", ")}</span>}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button onClick={() => setOpen((v) => !v)} className={button({ variant: "ghost", size: "sm" })}>{open ? "Hide comparison" : "Compare"}</button>
            {onLink && s.level !== "otherLang" && (
              <button disabled={busy} onClick={() => onLink(s.card)} className={button({ size: "sm" })}><LuLink className="size-4" /> Link to this card</button>
            )}
          </div>
        </div>
      </div>
      {open && <div className="mt-2"><Compare s={s} /></div>}
    </div>
  );
}

/**
 * Card database linking for one product: why it is (not) linked, suggested cards, corrections, manual search.
 * mode "live": actions are saved at once (Card linking page). mode "form": changes go into the product form and are saved with it.
 */
export function LinkPanel({ product, ctx, mode, onChanged, onFormSet }: {
  product: LinkProduct;
  ctx: LinkContext | null;
  mode: "live" | "form";
  onChanged?: (p: LinkProduct) => void;
  onFormSet?: (patch: Partial<LinkProduct>) => void;
}) {
  const [d, setD] = useState<Diagnosis | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [tick, setTick] = useState(0);
  const [fixes, setFixes] = useState<Correction[] | null>(null);
  const [q, setQ] = useState({ name: product.name_en || product.name_de || "", set: product.set_code || product.set_name || "", number: product.card_number ?? "" });
  const [results, setResults] = useState<{ card: LinkCard; set: LinkSet }[] | null>(null);
  const [note, setNote] = useState("");
  const [alsoAlias, setAlsoAlias] = useState(true);
  const [alsoAll, setAlsoAll] = useState(false);
  const key = [product.id, product.card_id, product.game, product.name_de, product.name_en, product.set_name, product.set_code, product.card_number, product.card_language].join("|");

  useEffect(() => {
    if (!ctx) return;
    let alive = true;
    setErr("");
    const t = setTimeout(() => {
      diagnose(product, { ...ctx, cache: new Map() }).then((x) => alive && setD(x)).catch((e) => alive && setErr((e as Error).message));
    }, mode === "form" ? 400 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [key, ctx, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const link = async (c: LinkCard) => {
    setBusy(true); setErr(""); setMsg("");
    try {
      if (mode === "form") { onFormSet?.({ card_id: c.id }); setMsg(`Linked to ${cardEnglishName(c)} #${c.number} – click Save to keep it.`); }
      else {
        await linkProduct(ctx!.db, product.id, c.id, false, { price_cents: product.price_cents, stock: product.stock });
        setMsg(`Linked to ${cardEnglishName(c)} #${c.number}. Price and stock unchanged.`);
        onChanged?.({ ...product, card_id: c.id });
      }
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const unlink = async () => {
    if (!confirm("Remove the link to the card database? Price, stock and pictures stay as they are.")) return;
    setBusy(true); setErr("");
    try {
      if (mode === "form") onFormSet?.({ card_id: null });
      else { await unlinkProduct(ctx!.db, product.id, true); onChanged?.({ ...product, card_id: null }); }
      setMsg("Link removed.");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const apply = async (list: Correction[]) => {
    setBusy(true); setErr("");
    try {
      const patch = Object.fromEntries(list.map((c) => [c.field, c.to])) as Partial<LinkProduct>;
      if (mode === "form") { onFormSet?.(patch); setMsg("Corrections put into the form – click Save to keep them."); }
      else {
        await applyCorrections(ctx!.db, product.id, list);
        const setFix = list.find((c) => c.field === "set_code" && c.setId);
        const extra: string[] = [];
        if (setFix && product.set_code && alsoAlias) { await saveAlias(ctx!.db, product.game, product.set_code, setFix.setId!, product.card_language); extra.push(`“${product.set_code}” saved as alias for future imports`); }
        if (setFix && product.set_code && alsoAll) {
          const n = await correctSetEverywhere(ctx!.db, product.game, product.set_code, { set_code: setFix.to, set_name: list.find((c) => c.field === "set_name")?.to ?? product.set_name ?? "" });
          extra.push(`${n} more unlinked product(s) with set code ${product.set_code} corrected`);
        }
        onChanged?.({ ...product, ...patch });
        setMsg([`${list.length} field(s) corrected.`, ...extra].join(" · "));
      }
      setFixes(null); setTick((t) => t + 1);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const search = async () => {
    if (!ctx) return;
    setBusy(true); setErr("");
    try { setResults(await searchCatalogue(ctx, product.game, { ...q, lang: product.card_language })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  // Reference picture (Korean/Chinese/Thai … cards whose own printing is not in the card database)
  const refAllowed = product.game === "pokemon" && usesJapaneseReference(product.card_language);
  const [refId, setRefId] = useState<number | null | undefined>(undefined);
  const [refSug, setRefSug] = useState<{ card: LinkCard; set: LinkSet } | null | undefined>(undefined);
  const [refResults, setRefResults] = useState<{ card: LinkCard; set: LinkSet }[] | null>(null);
  useEffect(() => {
    if (!refAllowed || !ctx || mode !== "live") return;
    loadReferences(ctx.db, [product.id]).then((m) => setRefId(m.has(product.id) ? m.get(product.id)! : undefined));
    findReference(product, { ...ctx, cache: new Map() }).then((x) => setRefSug(x ? { card: x.card, set: x.set } : null)).catch(() => setRefSug(null));
  }, [key, ctx, refAllowed]); // eslint-disable-line react-hooks/exhaustive-deps
  const useRef_ = async (c: LinkCard | null) => {
    setBusy(true); setErr(""); setMsg("");
    try {
      await setReference(ctx!.db, product.id, c ? c.id : null);
      setRefId(c ? c.id : null);
      setMsg(c ? `Japanese picture ${cardEnglishName(c)} #${c.number} is now shown. The card stays ${product.card_language}.` : "Reference picture removed.");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const searchRef = async () => {
    if (!ctx) return;
    setBusy(true); setErr("");
    try { setRefResults(await searchCatalogue(ctx, product.game, { ...q, lang: "JP" })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  // The set has fewer cards in our database than the number on the card (e.g. Shiny Star V: 190 vs #322):
  // load the missing cards of exactly this set from CardCorpus (free, no limit) – nothing existing is replaced.
  const fillable = product.game === "pokemon" && d?.state === "notfound" && !!d.sets[0] && !!d.sets[0].lang && ["ja", "zh-cn", "zh-tw", "ko", "th", "id", "en"].includes(d.sets[0].lang);
  const fill = async () => {
    if (!ctx || !d?.sets[0]) return;
    setBusy(true); setErr(""); setMsg("Loading the missing cards of this set from CardCorpus …");
    try {
      const { data: src } = await ctx.db.from("catalog_sources").select("use_images").eq("id", "cardcorpus").maybeSingle();
      const getJson = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`CardCorpus HTTP ${r.status}`); return r.json(); };
      const r = await fillSet({ db: ctx.db, set: d.sets[0], getJson, useImages: !!(src as { use_images?: boolean } | null)?.use_images });
      ctx.cache?.clear();
      setMsg(r.note + (r.added ? " – checking the link again …" : ""));
      setTick((t) => t + 1);
      window.dispatchEvent(new Event("catalog-cards-added"));
    } catch (e) { setErr((e as Error).message); setMsg(""); } finally { setBusy(false); }
  };
  const report = async () => {
    setBusy(true); setErr("");
    try { await reportMissing(ctx!.db, product, d?.summary ?? "", note); setMsg("Reported. You find it under Card linking → Reported missing cards."); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  if (!ctx || !d) return <p className="flex items-center gap-2 text-[13px] text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Checking the card database…{err && <span className="text-sale"> {err}</span>}</p>;

  return (
    <div className="space-y-3 rounded-[12px] border border-line bg-canvas p-3">
      <div className="flex flex-wrap items-center gap-2">
        <StateBadge s={d.state} />
        <button disabled={busy} onClick={() => setTick((t) => t + 1)} className={button({ variant: "ghost", size: "sm" })}><LuRefreshCw className="size-4" /> Retry automatic matching</button>
        {product.card_id != null && <button disabled={busy} onClick={unlink} className={button({ variant: "outline", size: "sm" })}><LuUnlink className="size-4" /> Unlink incorrect card</button>}
      </div>
      <p className="text-[13.5px]">{d.summary}</p>
      {d.reasons.length > 0 && <ul className="list-disc pl-5 text-[12.5px] text-muted">{d.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      {d.fix && <p className="flex gap-1.5 text-[13px]"><LuWand className="mt-0.5 size-4 shrink-0 text-link" /><span><b>What to do:</b> {d.fix}</span></p>}
      {fillable && mode === "live" && (
        <button disabled={busy} onClick={fill} className={button({ variant: "outline", size: "sm" })}><LuRefreshCw className="size-4" /> Load missing cards of {d.sets[0].name_noctaris || d.sets[0].name} (CardCorpus)</button>
      )}

      {d.state === "linked" && d.linked && (
        <div className="flex gap-3 text-[13px]">
          <CardImage src={d.linked.image_small} alt={cardEnglishName(d.linked)} className="aspect-[63/88] w-[74px] rounded-[6px]" />
          <span><b className="block">{cardEnglishName(d.linked)}</b>#{d.linked.number}{d.linked.rarity ? ` · ${d.linked.rarity}` : ""}</span>
        </div>
      )}

      {(d.state === "auto" || (d.state === "wrong" && d.suggestions[0]?.level === "exact")) && d.suggestions[0] && (
        <button disabled={busy} onClick={() => link(d.suggestions[0].card)} className={button({ size: "sm" })}><LuCheck className="size-4" /> Link to {cardEnglishName(d.suggestions[0].card)} #{d.suggestions[0].card.number}</button>
      )}

      {d.corrections.length > 0 && !fixes && (
        <button disabled={busy} onClick={() => setFixes(d.corrections)} className={button({ variant: "outline", size: "sm" })}><LuWand className="size-4" /> Apply suggested correction…</button>
      )}
      {fixes && (
        <div className="rounded-[10px] border border-brand/30 bg-surface p-3 text-[13px]">
          <b className="block">These fields will change:</b>
          <ul className="mt-1 space-y-1">
            {d.corrections.map((c) => (
              <li key={c.field}>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={fixes.includes(c)} onChange={(e) => setFixes((f) => (e.target.checked ? [...(f ?? []), c] : (f ?? []).filter((x) => x !== c)))} />
                  {c.label}: <span className="text-muted line-through">{c.from || "empty"}</span> → <b>{c.to}</b>
                </label>
              </li>
            ))}
          </ul>
          {mode === "live" && product.set_code && fixes.some((c) => c.field === "set_code") && (
            <div className="mt-2 space-y-1 text-[12.5px]">
              <label className="flex items-center gap-2"><input type="checkbox" checked={alsoAlias} onChange={(e) => setAlsoAlias(e.target.checked)} /> Save “{product.set_code}” as alias for this set (next Excel imports find it)</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={alsoAll} onChange={(e) => setAlsoAll(e.target.checked)} /> Apply the same set correction to all other unlinked {product.game} products with set code “{product.set_code}”</label>
            </div>
          )}
          <p className="mt-1 text-[12px] text-muted">Card language, variant, SKU, price and stock are never changed here.</p>
          <div className="mt-2 flex gap-2">
            <button disabled={busy || !fixes.length} onClick={() => apply(fixes)} className={button({ size: "sm" })}>{mode === "form" ? "Put into form" : "Save corrections"}</button>
            <button onClick={() => setFixes(null)} className={button({ variant: "ghost", size: "sm" })}>Cancel</button>
          </div>
        </div>
      )}

      {d.state === "wrong" && d.linked && <p className="text-[12.5px] text-muted">Now linked: {cardEnglishName(d.linked)} #{d.linked.number}. Linking another card replaces it; price and stock stay.</p>}
      {d.suggestions.length > 0 && d.state !== "linked" && (
        <div>
          <b className="text-[12px] uppercase tracking-wide text-faint">Suggested cards</b>
          <div className="mt-1.5 grid gap-2 lg:grid-cols-2">{d.suggestions.slice(0, 8).map((s) => <SuggestionCard key={`${s.card.id}-${s.level}`} s={s} busy={busy} onLink={link} />)}</div>
        </div>
      )}

      <details className="rounded-[10px] border border-line bg-surface p-2.5">
        <summary className="cursor-pointer text-[13px] font-semibold"><LuSearch className="mr-1 inline size-4" /> Search card database / link to existing card</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_120px_auto]">
          <input value={q.name} onChange={(e) => setQ({ ...q, name: e.target.value })} placeholder="Card name" aria-label="Card name" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]" />
          <input value={q.set} onChange={(e) => setQ({ ...q, set: e.target.value })} placeholder="Set name or code" aria-label="Set" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]" />
          <input value={q.number} onChange={(e) => setQ({ ...q, number: e.target.value })} placeholder="Number" aria-label="Number" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]" />
          <button disabled={busy} onClick={search} className={button({ size: "sm" })}>Find matching card</button>
        </div>
        <p className="mt-1 text-[11.5px] text-muted">Searches the {product.card_language ? `${product.card_language} ` : ""}catalogue of {product.game}. Name or number is needed.</p>
        {results && (results.length === 0
          ? <p className="mt-2 text-[13px] text-muted">No card found. Try only the number, or only the name.</p>
          : <div className="mt-2 grid gap-2 lg:grid-cols-2">{results.map((r) => (
              <SuggestionCard key={r.card.id} busy={busy} onLink={link} s={{ card: r.card, set: r.set, level: "number", matching: [], conflicting: [], fields: [] }} />
            ))}</div>)}
      </details>

      {mode === "live" && refAllowed && d.state !== "linked" && (
        <details open={refSug != null || !!refId} className="rounded-[10px] border border-brand/30 bg-surface p-2.5">
          <summary className="cursor-pointer text-[13px] font-semibold">Reference picture (Japanese) – card stays {product.card_language}</summary>
          <p className="mt-1 text-[12px] text-muted">Rule: Korean, Thai, Indonesian and Chinese cards may show the Japanese picture of the SAME card (same set code, number and name) when their own printing is missing. The product page says “Picture shown in Japanese”.</p>
          {refId === undefined && refSug === undefined && <p className="mt-1 text-[12.5px] text-muted">Looking for the Japanese card…</p>}
          {refId ? <p className="mt-1 text-[12.5px]">A reference picture is set (card {refId}). <button disabled={busy} onClick={() => useRef_(null)} className="font-semibold text-sale hover:underline">Remove</button></p> : null}
          {refSug && refSug.card.id !== refId && (
            <div className="mt-2 flex items-center gap-3 text-[13px]">
              <CardImage src={refSug.card.image_small} alt="" className="aspect-[63/88] w-[64px] rounded-[6px]" />
              <span className="flex-1"><b className="block">{cardEnglishName(refSug.card)} #{refSug.card.number}</b>{refSug.set.external_id} (Japanese) – same set code, number and name</span>
              <button disabled={busy} onClick={() => useRef_(refSug.card)} className={button({ size: "sm" })}><LuCheck className="size-4" /> Use this picture</button>
            </div>
          )}
          {refSug === null && !refId && <p className="mt-1 text-[12.5px] text-muted">No sure Japanese card found automatically. Search below and choose it yourself (check the artwork).</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <button disabled={busy} onClick={searchRef} className={button({ variant: "outline", size: "sm" })}><LuSearch className="size-4" /> Search Japanese cards (name / set / number above)</button>
          </div>
          {refResults && (refResults.length === 0 ? <p className="mt-2 text-[13px] text-muted">No Japanese card found.</p> : (
            <ul className="mt-2 grid gap-2 lg:grid-cols-2">{refResults.map((r) => (
              <li key={r.card.id} className="flex items-center gap-2 rounded-[8px] border border-line p-2 text-[12.5px]">
                <CardImage src={r.card.image_small} alt="" className="aspect-[63/88] w-[52px] rounded-[5px]" />
                <span className="flex-1"><b className="block">{cardEnglishName(r.card)}</b>#{r.card.number} · {r.set.external_id}</span>
                <button disabled={busy} onClick={() => useRef_(r.card)} className={button({ variant: "outline", size: "sm" })}>Use picture</button>
              </li>))}
            </ul>))}
        </details>
      )}

      {mode === "live" && ["notfound", "noset"].includes(d.state) && (
        <details className="rounded-[10px] border border-line bg-surface p-2.5">
          <summary className="cursor-pointer text-[13px] font-semibold"><LuFlag className="mr-1 inline size-4" /> Report missing catalogue card</summary>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional note (e.g. where you saw the card)" className="mt-2 h-16 w-full rounded-[8px] border border-line bg-surface p-2 text-[13px]" />
          <button disabled={busy} onClick={report} className={button({ variant: "outline", size: "sm" })}>Report</button>
        </details>
      )}

      {msg && <p className="flex items-center gap-1.5 text-[13px] text-ok"><LuCheck className="size-4" /> {msg}</p>}
      {err && <p className="flex items-center gap-1.5 text-[13px] text-sale"><LuTriangleAlert className="size-4" /> {err}</p>}
    </div>
  );
}
