// Cards for the first homepage banner slide (bug 22 Dec 2026: placeholder cards flashed for ~1.5 s).
//
// Rules:
//  • Nothing but the real picks is ever shown: while loading the banner shows neutral card shapes.
//  • Admin slots (featured_slots) and the automatic pick are requested at the same time; the admin slots are
//    small and fast, the automatic pick (featured_auto) is slow and only needed for empty slots.
//  • The last verified result is kept on this device together with a fingerprint of the admin slots.
//    It is shown only once the admin slots were read and still match – so a change in Admin → Featured cards
//    is never hidden behind old picks (the fingerprint changes → the old copy is not used).
//  • Requested once per page load (shared by every component), started early from main.tsx on the home page.
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { combineHero, featuredSlots, heroAuto, heroFallback, type HeroCard } from "./catalog";

export type { HeroCard };
export type HeroState = { status: "loading" } | { status: "ok"; cards: HeroCard[] } | { status: "empty" };

const KEY = "noctaris-hero-v1";
type Saved = { sig: string; cards: HeroCard[] };

let state: HeroState = { status: "loading" };
let running: Promise<void> | null = null;
const listeners = new Set<(s: HeroState) => void>();
function publish(s: HeroState) {
  state = s;
  for (const l of listeners) l(s);
}

function readSaved(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    return v && typeof v.sig === "string" && Array.isArray(v.cards) && v.cards.length ? v : null;
  } catch { return null; }
}
function writeSaved(v: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode / full */ }
}

/** Fingerprint of the admin slots (position → card). Changes whenever a slot is set, changed or cleared. */
export function slotSignature(slots: Map<number, HeroCard>) {
  return [...slots].sort((a, b) => a[0] - b[0]).map(([pos, c]) => `${pos}:${c.id}`).join(",");
}

/** Ask the browser to fetch the banner pictures first (they are the biggest thing above the fold). */
const preloaded = new Set<string>();
function preload(cards: HeroCard[]) {
  if (typeof document === "undefined") return;
  for (const c of cards.slice(0, 3)) {
    if (!c.src || preloaded.has(c.src)) continue;
    preloaded.add(c.src);
    const l = document.createElement("link");
    l.rel = "preload";
    l.as = "image";
    l.href = c.src;
    l.setAttribute("fetchpriority", "high");
    document.head.appendChild(l);
  }
}

export function startHeroCards(): Promise<void> {
  if (running) return running;
  if (!supabase) { publish({ status: "empty" }); return (running = Promise.resolve()); }
  const db = supabase;
  const saved = readSaved();
  if (saved) preload(saved.cards); // most likely still right – fetched early, shown only after the check below
  const autoP = heroAuto(db).catch(() => null); // slow – started now, used only for slots the admin left empty
  running = (async () => {
    const slots = await featuredSlots(db).catch(() => null);
    const sig = slots ? slotSignature(slots) : null;
    let cards: HeroCard[] = [];
    if (slots && slots.size >= 3) {
      cards = combineHero(slots, null); // all 3 chosen by the admin – no need to wait for the automatic pick
    } else {
      // Same admin slots as last time → show the last verified cards right away; the automatic part is refreshed below.
      if (saved && sig !== null && saved.sig === sig) publish({ status: "ok", cards: saved.cards });
      const auto = await autoP;
      cards = combineHero(slots ?? new Map(), auto);
      if (!cards.length) cards = await heroFallback(db).catch(() => []);
    }
    if (cards.length) {
      preload(cards);
      if (sig !== null) writeSaved({ sig, cards });
      publish({ status: "ok", cards });
    } else if (saved && sig === null) {
      publish({ status: "ok", cards: saved.cards }); // shop not reachable: the last verified picks are the best we have
    } else {
      publish({ status: "empty" });
    }
  })();
  return running;
}

/** After Admin → Featured cards saved a change: forget the copy on this device and load again. */
export function resetHeroCards() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  running = null;
  publish({ status: "loading" });
}

export function useHeroCards(): HeroState {
  const [s, setS] = useState<HeroState>(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    void startHeroCards();
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}
