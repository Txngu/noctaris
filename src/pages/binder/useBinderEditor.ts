// State of one open binder: the saved version from the database and the draft being edited.
// Nothing is "saved" until binder_save confirms it. A copy of the draft is kept in this browser so a closed tab
// or crash does not lose work (offered again when the binder is opened).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import {
  fetchBinder3, fetchCardsById, fetchHistory, fetchLimits, fetchPrices, priceKey, saveBinder, saveErrorKey,
  type BinderEvent, type BinderRow, type CardInfo, type Draft, type HistoryRow, type Limits, type PriceRow, type Slot,
} from "../../data/binder3";

const backupKey = (id: string) => `noc-binder-draft-${id}`;
type Backup = { version: number; draft: Draft; events: BinderEvent[] };

export function useBinderEditor(id: string) {
  const [binder, setBinder] = useState<BinderRow | null>(null);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const [version, setVersion] = useState(0);
  const [cards, setCards] = useState<Map<number, CardInfo>>(new Map());
  const [limits, setLimits] = useState<Limits>({ binder_max: 3, binder_max_cards: 3600, binder_max_pages: 100 });
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "missing" | "error">("loading");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ kind: "ok" | "error"; key: string } | null>(null);
  const [restore, setRestore] = useState<Backup | null>(null);
  const [prices, setPrices] = useState<Map<string, PriceRow>>(new Map());
  const events = useRef<BinderEvent[]>([]);
  const saveId = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return setStatus("error");
    try {
      const [res, lim] = await Promise.all([fetchBinder3(supabase, id), fetchLimits(supabase)]);
      setLimits(lim);
      if (!res) return setStatus("missing");
      setBinder(res.binder);
      setSaved(res.draft);
      setDraftState(res.draft);
      setVersion(res.binder.version);
      setCards(res.cards);
      events.current = [];
      setStatus("ok");
      fetchHistory(supabase, id).then(setHistory).catch(() => undefined);
      try {
        const b = JSON.parse(localStorage.getItem(backupKey(id)) ?? "null") as Backup | null;
        if (b && b.version === res.binder.version && JSON.stringify(b.draft) !== JSON.stringify(res.draft)) setRestore(b);
        else localStorage.removeItem(backupKey(id));
      } catch { /* storage not available */ }
    } catch {
      setStatus("error");
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved]);

  // Browser backup of unsaved work + warning when leaving the page.
  useEffect(() => {
    if (!draft || status !== "ok") return;
    try {
      if (dirty) localStorage.setItem(backupKey(id), JSON.stringify({ version, draft, events: events.current } satisfies Backup));
      else localStorage.removeItem(backupKey(id));
    } catch { /* full or blocked */ }
  }, [draft, dirty, id, version, status]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Change the draft; `ev` is recorded in the binder history when the change is saved. */
  const change = useCallback((next: Draft, ev?: BinderEvent | BinderEvent[]) => {
    setDraftState(next);
    if (ev) events.current.push(...(Array.isArray(ev) ? ev : [ev]));
    setSaveMsg(null);
  }, []);

  const learn = useCallback((list: CardInfo[]) => {
    if (!list.length) return;
    setCards((m) => {
      const n = new Map(m);
      for (const c of list) n.set(c.id, c);
      return n;
    });
  }, []);

  const savingRef = useRef(false);
  const save = useCallback(async (next?: Draft | unknown) => {
    // Called as a click handler too (then `next` is the click event) → use the current draft.
    const dd = next && typeof next === "object" && "items" in (next as Draft) ? (next as Draft) : draft;
    if (!supabase || !dd || savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setSaveMsg(null);
    saveId.current ??= crypto.randomUUID(); // same id on a retry → saved only once
    try {
      const v = await saveBinder(supabase, id, version, saveId.current, dd, events.current);
      saveId.current = null;
      events.current = [];
      setVersion(v);
      setSaved(dd);
      setBinder((b) => (b ? { ...b, name: dd.name, updated_at: new Date().toISOString() } : b));
      try { localStorage.removeItem(backupKey(id)); } catch { /* ignore */ }
      setSaveMsg({ kind: "ok", key: "bnd.saved" });
      fetchHistory(supabase, id).then(setHistory).catch(() => undefined);
      return true;
    } catch (e) {
      const key = saveErrorKey(String((e as Error).message));
      if (key !== "bnd.errGeneric") saveId.current = null;
      setSaveMsg({ kind: "error", key });
      return false;
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  }, [draft, id, version]);

  /**
   * Change + save in one step (adding cards): the success message is only shown after the database confirmed it.
   * If saving fails, the binder goes back to exactly how it was before, and the caller keeps the selection.
   */
  const commit = useCallback(async (next: Draft, ev?: BinderEvent | BinderEvent[]) => {
    const before = draft;
    const evLen = events.current.length;
    setDraftState(next);
    if (ev) events.current.push(...(Array.isArray(ev) ? ev : [ev]));
    const ok = await save(next);
    if (!ok) {
      setDraftState(before);
      events.current.splice(evLen);
    }
    return ok;
  }, [draft, save]);

  const revert = useCallback(() => {
    if (!saved) return;
    setDraftState(saved);
    events.current = [];
    saveId.current = null;
    try { localStorage.removeItem(backupKey(id)); } catch { /* ignore */ }
    setSaveMsg({ kind: "ok", key: "bnd.reverted" });
  }, [id, saved]);

  const applyRestore = useCallback(async () => {
    if (!restore || !supabase) return;
    const missing = [...new Set(restore.draft.items.map((s) => s.card_id))].filter((c) => !cards.has(c));
    if (missing.length) learn(await fetchCardsById(supabase, missing).catch(() => []));
    setDraftState(restore.draft);
    events.current = restore.events ?? [];
    setRestore(null);
  }, [cards, learn, restore]);
  const dropRestore = useCallback(() => {
    try { localStorage.removeItem(backupKey(id)); } catch { /* ignore */ }
    setRestore(null);
  }, [id]);

  // Our prices for the cards in the binder (only when stocked; NM first, else cheapest).
  // Always the current shop price (computed in the database from our products – never sent by the browser).
  const priceSig = useMemo(() => [...new Set((draft?.items ?? []).map((s) => priceKey(s.card_id, s.lang, s.variant)))].sort().join(","), [draft]);
  const [priceStatus, setPriceStatus] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const loadPrices = useCallback(async () => {
    const d = draftRef.current;
    if (!supabase || !d) return;
    if (!d.items.length) { setPrices(new Map()); setPriceStatus("ok"); return; }
    setPriceStatus((st) => (st === "ok" ? st : "loading"));
    try {
      setPrices(await fetchPrices(supabase, d.items.map((s) => ({ card_id: s.card_id, lang: s.lang, variant: s.variant }))));
      setPriceStatus("ok");
    } catch {
      setPriceStatus("error");
    }
  }, []);
  useEffect(() => {
    if (!draft) return;
    const t = window.setTimeout(loadPrices, 300);
    return () => window.clearTimeout(t);
  }, [priceSig, loadPrices]); // eslint-disable-line react-hooks/exhaustive-deps
  // Shop prices change → refresh when the tab comes back and every 5 minutes.
  useEffect(() => {
    const onVis = () => document.visibilityState === "visible" && loadPrices();
    document.addEventListener("visibilitychange", onVis);
    const id = window.setInterval(loadPrices, 5 * 60 * 1000);
    return () => { document.removeEventListener("visibilitychange", onVis); window.clearInterval(id); };
  }, [loadPrices]);

  /** Binder colour: applied at once and saved right away (independent of other unsaved changes). */
  const [colorBusy, setColorBusy] = useState(false);
  const setColor = useCallback(async (c: Draft["color"]): Promise<boolean> => {
    if (!supabase || !draft || !saved || colorBusy) return false;
    if (c === draft.color) return true;
    const prev = saved.color;
    setDraftState((d) => (d ? { ...d, color: c } : d));
    setSaved((sv) => (sv ? { ...sv, color: c } : sv));
    setColorBusy(true);
    const { error } = await supabase.from("binders").update({ color: c }).eq("id", id);
    setColorBusy(false);
    if (error) {
      setDraftState((d) => (d ? { ...d, color: prev } : d));
      setSaved((sv) => (sv ? { ...sv, color: prev } : sv));
      setSaveMsg({ kind: "error", key: /check constraint/.test(error.message) ? "bnd.colorNeedsUpdate" : "bnd.colorError" });
      return false;
    }
    setBinder((b) => (b ? { ...b, color: c } : b));
    setSaveMsg({ kind: "ok", key: "bnd.colorSaved" });
    return true;
  }, [colorBusy, draft, id, saved]);
  /**
   * Personal price etc. of one copy after it was stored in the database: changed in the draft and in the saved copy,
   * so it does not count as an unsaved change. `persisted=false` (copy not saved yet) → only the draft changes.
   */
  const patchSlot = useCallback((uid: string, patch: Partial<Slot>, persisted = true) => {
    const apply = (d: Draft | null) => (d ? { ...d, items: d.items.map((s) => (s.uid === uid ? { ...s, ...patch } : s)) } : d);
    setDraftState(apply);
    if (persisted) setSaved(apply);
  }, []);
  const priceOf = useCallback((s: Pick<Slot, "card_id" | "lang" | "variant">) => prices.get(priceKey(s.card_id, s.lang, s.variant)) ?? null, [prices]);

  return { binder, saved, draft, version, cards, limits, history, status, saving, saveMsg, restore, dirty, change, commit, learn, save, revert, applyRestore, dropRestore, priceOf, priceStatus, reloadPrices: loadPrices, setColor, colorBusy, patchSlot, reload: load };
}
