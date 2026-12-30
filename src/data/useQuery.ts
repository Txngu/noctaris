import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

export type QueryState<T> =
  | { status: "loading" }
  | { status: "offline" } // Supabase not configured
  | { status: "error"; error: string; retry: () => void }
  | { status: "ok"; data: T };

const cache = new Map<string, { at: number; data: unknown }>();
// ─── Kept on the device (IndexedDB) for big lists, so a returning visitor sees them at once ───────
// Only for keys listed here. Shown immediately, then refreshed from the shop in the background.
const PERSIST = new Set(["singles-all", "singles-main"]);
const IDB = "noctaris-cache";
function idb(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    try {
      const r = indexedDB.open(IDB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("q");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    } catch { ok(null); }
  });
}
async function diskGet(key: string): Promise<{ at: number; data: unknown } | null> {
  const db = await idb(); if (!db) return null;
  return new Promise((ok) => { try { const r = db.transaction("q").objectStore("q").get(key); r.onsuccess = () => ok(r.result ?? null); r.onerror = () => ok(null); } catch { ok(null); } });
}
async function diskSet(key: string, v: { at: number; data: unknown }) {
  const db = await idb(); if (!db) return;
  try { db.transaction("q", "readwrite").objectStore("q").put(v, key); } catch { /* full or private mode */ }
}
/** Load a query into the cache ahead of time (e.g. the Single cards list while the visitor is on the home page). */
export async function prefetch<T>(key: string, fn: (db: SupabaseClient) => Promise<T>) {
  if (!supabase || cache.has(key)) return;
  try {
    const data = await fetchOnce(key, () => fn(supabase!), true);
    remember(key, data);
    if (PERSIST.has(key)) void diskSet(key, { at: Date.now(), data });
  } catch { /* the page loads it normally */ }
}

/** Requests already on their way: a second component asking the same thing waits for the same answer. */
const inflight = new Map<string, Promise<unknown>>();
function fetchOnce<T>(key: string, fn: () => Promise<T>, useCache: boolean): Promise<T> {
  if (!useCache) return fn();
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
const TTL = 60_000;
const MAX = 150;
/** Keeps the cache small: expired entries go, and at most MAX entries are kept (oldest first out). */
function remember(key: string, data: unknown) {
  const now = Date.now();
  cache.delete(key);
  cache.set(key, { at: now, data });
  for (const [k, v] of cache) {
    if (cache.size <= MAX && now - v.at < TTL) break;
    if (now - v.at >= TTL || cache.size > MAX) cache.delete(k);
  }
}

/**
 * Minimal data hook with a 60 s in-memory cache.
 * `key` must change whenever the query inputs change.
 */
export function useQuery<T>(key: string, fn: (db: SupabaseClient) => Promise<T>, opts: { cache?: boolean } = {}): QueryState<T> {
  const useCache = opts.cache !== false;
  const [state, setState] = useState<QueryState<T>>(() => {
    if (!supabase) return { status: "offline" };
    // also an older answer is shown at once (going back feels instant); it is refreshed in the background
    const hit = useCache ? cache.get(key) : undefined;
    return hit ? { status: "ok", data: hit.data as T } : { status: "loading" };
  });
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(() => {
    if (!supabase) return setState({ status: "offline" });
    const hit = useCache ? cache.get(key) : undefined;
    if (hit && Date.now() - hit.at < TTL) return setState({ status: "ok", data: hit.data as T });
    let alive = true;
    if (hit) setState({ status: "ok", data: hit.data as T }); // stale but shown – no loading flash
    else setState({ status: "loading" });
    // nothing in memory: show the copy kept on this device right away (refreshed below)
    if (!hit && useCache && PERSIST.has(key)) void diskGet(key).then((d) => { if (alive && d && !cache.has(key)) setState({ status: "ok", data: d.data as T }); });
    fetchOnce(key, () => fnRef.current(supabase!), useCache)
      .then((data) => {
        if (useCache) remember(key, data);
        if (useCache && PERSIST.has(key)) void diskSet(key, { at: Date.now(), data });
        if (alive) setState({ status: "ok", data });
      })
      .catch((e: unknown) => {
        if (alive && hit) return; // keep showing the older answer
        if (alive) setState({ status: "error", error: e instanceof Error ? e.message : String(e), retry: run });
      });
    return () => {
      alive = false;
    };
  }, [key, useCache]);

  useEffect(() => run(), [run]);
  // the connection came back: load again what failed (owner, 29 Dec 2026 – no manual reload needed)
  const stateRef = useRef(state);
  stateRef.current = state;
  useEffect(() => {
    const again = () => { if (stateRef.current.status === "error") run(); };
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [run]);
  return state;
}
