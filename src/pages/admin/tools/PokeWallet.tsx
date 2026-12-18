import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { LuCircleAlert, LuUpload, LuDownload, LuLoaderCircle, LuPause, LuPlay, LuPlus, LuRefreshCw, LuX } from "react-icons/lu";
import { supabase } from "../../../lib/supabase";
import { navigate, useLocation } from "../../../lib/router";
import { button } from "../../../components/ui/Button";
import { cn } from "../../../lib/cn";
import { MissingImages } from "./MissingImages";
import { CardLinking } from "./CardLinking";
import { CardSources } from "./CardSources";
import { importMapping, langGroup, setGroup, type MappingFile } from "../../../data/setMaster";
import { useLinkContext } from "./LinkPanel";
import { RecheckSummary } from "./RecheckSummary";
import { loadRecheckProducts, recheckProducts, type RecheckReport } from "../../../data/recheck";
import { matchesSearch } from "../../../shared/searchText.mjs";

// Admin → PokéWallet API: free plan only. The browser never calls PokéWallet – it reads what the hourly
// GitHub job stored and changes settings / the queue. All PokéWallet requests run server-side with the key
// from GitHub Secrets, through one shared budget in the database (pw_reserve).

const GAMES = ["pokemon", "onepiece", "yugioh", "magic", "riftbound"] as const;
const GAME_LABEL: Record<string, string> = { pokemon: "Pokémon", onepiece: "One Piece", yugioh: "Yu-Gi-Oh!", magic: "Magic", lorcana: "Lorcana", digimon: "Digimon", riftbound: "Riftbound" };
const FREE = { hour: 100, day: 1000 };
const TABS = ["overview", "sources", "usage", "sync", "coverage", "images", "unmatched", "sets", "cache", "settings"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { overview: "Overview", sources: "All card sources (PokéWallet · CardCorpus · TCGdex)", usage: "API usage", sync: "Synchronization", coverage: "Database coverage", images: "Missing images", unmatched: "Unmatched inventory", sets: "Set mapping (Cardmarket ↔ PokéWallet)", cache: "Cache & storage", settings: "Settings" };

type Overview = {
  hour_used: number; day_used: number; hour_sync: number; day_sync: number; avg_ms: number | null; oldest_in_hour: string | null; oldest_in_day: string | null;
  state: { hour_left: number | null; day_left: number | null; reported_at: string | null; blocked_until: string | null; last_ok_at: string | null; last_run_at: string | null; last_run_note: string | null; key_status: string | null } | null;
  tasks_pending: number; tasks_failed: number; tasks_review: number; pw_sets: number; pw_sets_matched: number; pw_cards: number; pw_cards_linked: number; pw_sealed: number;
  images_stored: number; image_bytes: number; cards: number; cards_no_image: number; sets: number; sets_no_logo: number; unlinked: number;
};
type Settings = {
  auto_sync: boolean; paused: boolean; interval_min: number; bg_hour: number; bg_day: number; admin_hour: number; admin_day: number; meta_days: number; retry_hours: number; max_attempts: number;
  games: string[]; langs: string[]; sync_new_sets: boolean; sync_images: boolean; sync_sealed: boolean; market_prices: boolean; legacy_sources: boolean; priorities: Record<string, number>;
};
type Task = { id: number; type: string; game: string; ref: string; label: string | null; priority: number; status: string; progress: number; est_requests: number | null; used_requests: number; created_at: string; last_attempt: string | null; next_retry: string | null; error: string | null; attempts: number; created_by: string };
type PwSet = { game: string; pw_set_id: string; set_code: string | null; name: string; language: string | null; release_date: string | null; card_count: number | null; set_id: number | null; match_status: string; cards_synced_at: string | null; checked_at: string };

const fmtDate = (s: string | null | undefined) => (s ? new Date(s).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }) : "—");
const NEEDS_SQL = (m: string) => /pw_|relation|does not exist|PGRST20[25]/.test(m) ? "Run supabase/shop19.sql in Supabase first." : m;

function Bar({ used, max, label }: { used: number; max: number; label: string }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between text-[12.5px]"><span className="text-muted">{label}</span><b className="tabular-nums">{used} / {max} · {Math.max(0, max - used)} left</b></div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-sunken"><div className={cn("h-full rounded-full", pct >= 90 ? "bg-sale" : pct >= 70 ? "bg-[#e8a33d]" : "bg-brand")} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
function Stat({ k, v, to, onClick }: { k: string; v: ReactNode; to?: string; onClick?: () => void }) {
  const inner = <><dt className="text-muted">{k}{(to || onClick) && <span className="text-link"> →</span>}</dt><dd className={cn("text-[16px] font-bold tabular-nums", (to || onClick) && "text-link")}>{v}</dd></>;
  return to || onClick
    ? <button onClick={onClick ?? (() => navigate(to!))} className="rounded-[8px] bg-sunken px-2.5 py-2 text-left hover:bg-tint">{inner}</button>
    : <div className="rounded-[8px] bg-sunken px-2.5 py-2">{inner}</div>;
}

export function PokeWallet() {
  const loc = useLocation();
  const tab = (TABS as readonly string[]).includes(loc.query.get("pw") ?? "") ? (loc.query.get("pw") as Tab) : "overview";
  const go = (t: Tab, extra = "") => navigate(`/admin?tab=pokewallet&pw=${t}${extra}`);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-ok/15 px-3 py-1 text-[12.5px] font-bold text-ok">Free plan · 100 requests/hour · 1,000/day</span>
        <span className="text-[12.5px] text-muted">Customers never trigger PokéWallet requests – the shop only reads our own database.</span>
      </div>
      <nav className="flex flex-wrap gap-1.5" aria-label="PokéWallet sections">
        {TABS.map((t) => (
          <button key={t} onClick={() => go(t)} aria-current={tab === t ? "page" : undefined} className={cn("rounded-full border px-3 py-1 text-[13px] font-semibold", tab === t ? "border-brand bg-brand text-on-brand" : "border-line bg-surface hover:bg-tint")}>{TAB_LABEL[t]}</button>
        ))}
      </nav>
      {tab === "overview" && <OverviewTab go={go} />}
      {tab === "sources" && <CardSources />}
      {tab === "usage" && <UsageTab />}
      {tab === "sync" && <SyncTab />}
      {tab === "coverage" && <CoverageTab />}
      {tab === "images" && <><p className="text-[13px] text-muted">Card pictures are filled every hour by the PokéWallet job (stocked cards first), within the shared budget. Uploaded pictures are never replaced.</p><MissingImages /></>}
      {tab === "unmatched" && <CardLinking />}
      {tab === "sets" && <SetsTab />}
      {tab === "cache" && <CacheTab go={go} />}
      {tab === "settings" && <SettingsTab />}
    </div>
  );
}

function useOverview() {
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { supabase?.rpc("pw_overview").then(({ data, error }) => (error ? setErr(NEEDS_SQL(error.message)) : setO(data as Overview))); }, []);
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);
  return { o, err, load };
}
function useSettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => { supabase?.from("pw_settings").select("*").eq("id", 1).maybeSingle().then(({ data, error }) => (error ? setErr(NEEDS_SQL(error.message)) : setS(data as Settings))); }, []);
  useEffect(load, [load]);
  return { s, setS, err, load };
}

function OverviewTab({ go }: { go: (t: Tab, extra?: string) => void }) {
  const { o, err, load } = useOverview();
  const { s } = useSettings();
  if (err) return <p className="text-sale">{err}</p>;
  if (!o) return <p className="flex items-center gap-2 text-muted"><LuLoaderCircle className="size-4 animate-spin" /> Loading…</p>;
  const st = o.state;
  const key = st?.key_status === "ok" ? ["Connected", "text-ok"] : st?.key_status === "invalid" ? ["Key invalid – check the GitHub secret POKEWALLET_API_KEY", "text-sale"] : st?.key_status === "missing" ? ["No key – add the GitHub secret POKEWALLET_API_KEY", "text-sale"] : ["Not checked yet (first hourly run pending)", "text-muted"];
  const nextHour = o.oldest_in_hour ? new Date(new Date(o.oldest_in_hour).getTime() + 36e5) : null;
  const nextDay = o.oldest_in_day ? new Date(new Date(o.oldest_in_day).getTime() + 864e5) : null;
  const nextRun = new Date(); nextRun.setMinutes(23, 0, 0); if (nextRun < new Date()) nextRun.setHours(nextRun.getHours() + 1);
  return (
    <div className="space-y-4">
      <section className="grid gap-3 rounded-[12px] border border-line bg-surface p-4 md:grid-cols-2">
        <Bar used={o.hour_used} max={FREE.hour} label="Requests this hour (all jobs)" />
        <Bar used={o.day_used} max={FREE.day} label="Requests last 24 h (all jobs)" />
        <Bar used={o.hour_sync} max={s?.bg_hour ?? 80} label="Background sync – hourly budget" />
        <Bar used={o.day_sync} max={s?.bg_day ?? 800} label="Background sync – daily budget" />
        <p className="text-[12.5px] text-muted md:col-span-2">
          Hour window frees up {nextHour ? `from ${fmtDate(nextHour.toISOString())}` : "now"} · day window {nextDay ? `from ${fmtDate(nextDay.toISOString())}` : "now"} (rolling).
          {st?.hour_left != null && <> PokéWallet reported {st.hour_left} left this hour, {st.day_left ?? "?"} today ({fmtDate(st.reported_at)}).</>}
          {st?.blocked_until && new Date(st.blocked_until) > new Date() && <b className="text-sale"> Paused after a rate-limit answer until {fmtDate(st.blocked_until)}.</b>}
        </p>
      </section>
      <dl className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-3 lg:grid-cols-4">
        <Stat k="API connection" v={<span className={cn("text-[14px]", key[1])}>{key[0]}</span>} />
        <Stat k="Plan" v="Free" />
        <Stat k="Last successful request" v={fmtDate(st?.last_ok_at)} />
        <Stat k="Last sync run" v={<span className="text-[14px]">{fmtDate(st?.last_run_at)}{st?.last_run_note ? ` · ${st.last_run_note}` : ""}</span>} />
        <Stat k="Next scheduled run" v={s?.auto_sync && !s.paused ? fmtDate(nextRun.toISOString()) : "paused"} />
        <Stat k="Average response time (24 h)" v={o.avg_ms != null ? `${o.avg_ms} ms` : "—"} />
        <Stat k="PokéWallet sets stored" v={`${o.pw_sets.toLocaleString()} (${o.pw_sets_matched.toLocaleString()} matched)`} onClick={() => go("sets")} />
        <Stat k="PokéWallet cards stored" v={`${o.pw_cards.toLocaleString()} (${o.pw_cards_linked.toLocaleString()} linked)`} onClick={() => go("coverage")} />
        <Stat k="Sealed products stored" v={o.pw_sealed.toLocaleString()} />
        <Stat k="Pictures stored from PokéWallet" v={o.images_stored.toLocaleString()} onClick={() => go("cache")} />
        <Stat k="Cards without picture" v={o.cards_no_image.toLocaleString()} onClick={() => go("images")} />
        <Stat k="Sets without logo" v={o.sets_no_logo.toLocaleString()} to="/admin?tab=setimages" />
        <Stat k="In stock, not linked" v={o.unlinked.toLocaleString()} onClick={() => go("unmatched")} />
        <Stat k="Pending tasks" v={o.tasks_pending.toLocaleString()} onClick={() => go("sync", "&status=pending")} />
        <Stat k="Failed tasks" v={o.tasks_failed.toLocaleString()} onClick={() => go("sync", "&status=failed")} />
        <Stat k="Waiting for review" v={o.tasks_review.toLocaleString()} onClick={() => go("sync", "&status=review")} />
        <Stat k="Cache hit rate" v={<span className="text-[13px]">100 % – shop pages only read the database</span>} />
      </dl>
      <button onClick={load} className={button({ variant: "ghost", size: "sm" })}><LuRefreshCw className="size-4" /> Refresh</button>
    </div>
  );
}

type UsageRow = { day: string; purpose: string; game: string; endpoint: string; kind: string; ok: number; failed: number; limited: number; avg_ms: number | null };
function UsageTab() {
  const [days, setDays] = useState(7);
  const [rows, setRows] = useState<UsageRow[] | null>(null);
  const [err, setErr] = useState("");
  const [f, setF] = useState({ game: "", endpoint: "", status: "" });
  useEffect(() => { setRows(null); supabase?.rpc("pw_usage", { p_days: days }).then(({ data, error }) => (error ? setErr(NEEDS_SQL(error.message)) : setRows(data as UsageRow[]))); }, [days]);
  const shown = (rows ?? []).filter((r) => (!f.game || r.game === f.game) && (!f.endpoint || r.endpoint === f.endpoint) && (!f.status || (f.status === "ok" ? r.ok : f.status === "limited" ? r.limited : r.failed)));
  const sum = (by: (r: UsageRow) => string) => { const m = new Map<string, { ok: number; failed: number; limited: number }>(); for (const r of shown) { const k = by(r); const v = m.get(k) ?? { ok: 0, failed: 0, limited: 0 }; v.ok += r.ok; v.failed += r.failed; v.limited += r.limited; m.set(k, v); } return [...m].sort((a, b) => b[1].ok + b[1].failed - (a[1].ok + a[1].failed)); };
  const perDay = sum((r) => r.day).sort((a, b) => a[0].localeCompare(b[0]));
  const max = Math.max(1, ...perDay.map(([, v]) => v.ok + v.failed));
  const total = shown.reduce((a, r) => ({ ok: a.ok + r.ok, failed: a.failed + r.failed, limited: a.limited + r.limited, image: a.image + (r.kind === "image" ? r.ok + r.failed : 0) }), { ok: 0, failed: 0, limited: 0, image: 0 });
  const Table = ({ title, data }: { title: string; data: [string, { ok: number; failed: number; limited: number }][] }) => (
    <div className="rounded-[12px] border border-line bg-surface p-3">
      <h3 className="mb-1 text-[14px] font-bold">{title}</h3>
      <table className="w-full text-[12.5px]"><thead><tr className="text-left text-faint"><th>Name</th><th className="text-right">OK</th><th className="text-right">Failed</th><th className="text-right">Rate limit</th></tr></thead>
        <tbody>{data.map(([k, v]) => <tr key={k} className="border-t border-line"><td className="py-1">{k}</td><td className="text-right tabular-nums">{v.ok}</td><td className="text-right tabular-nums">{v.failed}</td><td className="text-right tabular-nums">{v.limited}</td></tr>)}{!data.length && <tr><td colSpan={4} className="py-2 text-muted">No requests.</td></tr>}</tbody></table>
    </div>
  );
  if (err) return <p className="text-sale">{err}</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {[1, 7, 30].map((d) => <button key={d} onClick={() => setDays(d)} className={cn("rounded-full border px-3 py-1 text-[12.5px] font-semibold", days === d ? "border-brand bg-brand text-on-brand" : "border-line bg-surface")}>Last {d === 1 ? "24 hours" : `${d} days`}</button>)}
        <select value={f.game} onChange={(e) => setF({ ...f, game: e.target.value })} aria-label="Game" className="h-8 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All games</option>{[...new Set((rows ?? []).map((r) => r.game))].map((g) => <option key={g}>{g}</option>)}</select>
        <select value={f.endpoint} onChange={(e) => setF({ ...f, endpoint: e.target.value })} aria-label="Endpoint" className="h-8 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All endpoints</option>{[...new Set((rows ?? []).map((r) => r.endpoint))].map((g) => <option key={g}>{g}</option>)}</select>
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status" className="h-8 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">Any status</option><option value="ok">Successful</option><option value="failed">Failed</option><option value="limited">Rate limited</option></select>
      </div>
      {!rows ? <LuLoaderCircle className="size-4 animate-spin" /> : (<>
        <dl className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-5">
          <Stat k="Successful" v={total.ok} /><Stat k="Failed" v={total.failed} /><Stat k="Rate-limit answers" v={total.limited} /><Stat k="Image requests" v={total.image} /><Stat k="Customer-triggered" v="0 (none by design)" />
        </dl>
        <div className="rounded-[12px] border border-line bg-surface p-3">
          <h3 className="mb-2 text-[14px] font-bold">Requests per day</h3>
          <div className="flex h-[140px] items-end gap-1" role="img" aria-label="Requests per day">
            {perDay.map(([d, v]) => (
              <div key={d} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${d}: ${v.ok} ok, ${v.failed} failed`}>
                <div className="flex w-full max-w-[34px] flex-col justify-end" style={{ height: 110 }}>
                  {v.failed > 0 && <div className="w-full rounded-t-[3px] bg-sale" style={{ height: `${(v.failed / max) * 110}px` }} />}
                  <div className={cn("w-full bg-brand", v.failed === 0 && "rounded-t-[3px]")} style={{ height: `${(v.ok / max) * 110}px` }} />
                </div>
                <span className="text-[10.5px] text-faint">{d.slice(5)}</span>
              </div>
            ))}
            {!perDay.length && <p className="text-[13px] text-muted">No requests in this period.</p>}
          </div>
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          <Table title="By game" data={sum((r) => GAME_LABEL[r.game] ?? r.game)} />
          <Table title="By endpoint" data={sum((r) => `${r.endpoint}${r.kind === "image" ? " (image)" : ""}`)} />
          <Table title="By purpose" data={sum((r) => (r.purpose === "sync" ? "Background sync" : r.purpose === "admin" ? "Admin" : "Customer"))} />
        </div>
        <p className="text-[12px] text-muted">Logs keep the path only – never the API key or query values. Entries older than 90 days are removed.</p>
      </>)}
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = { pending: "Pending", running: "In progress", done: "Completed", paused: "Paused", failed: "Failed", waiting_limit: "Waiting for rate limit", review: "Waiting for administrator review", cancelled: "Cancelled" };
const TYPE_LABEL: Record<string, string> = { sets: "Set list", set_cards: "Cards of a set", set_logo: "Set logo", card_images: "Card pictures", sealed_image: "Sealed picture", new_releases: "New releases" };

function SyncTab() {
  const loc = useLocation();
  const [status, setStatus] = useState(loc.query.get("status") ?? "");
  const [game, setGame] = useState("");
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const { s, load: loadS } = useSettings();
  const [sets, setSets] = useState<PwSet[]>([]);
  const [setPick, setSetPick] = useState("");
  const load = useCallback(() => {
    if (!supabase) return;
    let q = supabase.from("pw_tasks").select("*").order("priority").order("created_at", { ascending: false }).limit(500);
    if (status === "pending") q = q.in("status", ["pending", "running", "waiting_limit"]);
    else if (status) q = q.eq("status", status);
    else q = q.neq("status", "cancelled");
    if (game) q = q.eq("game", game);
    q.then(({ data, error }) => (error ? setErr(NEEDS_SQL(error.message)) : setTasks(data as Task[])));
  }, [status, game]);
  useEffect(load, [load]);
  useEffect(() => { supabase?.from("pw_sets").select("game,pw_set_id,set_code,name,language,release_date,card_count,set_id,match_status,cards_synced_at,checked_at").order("release_date", { ascending: false }).limit(3000).then(({ data }) => setSets((data ?? []) as PwSet[])); }, []);
  const add = async (type: string, g: string, ref: string, label: string, priority = 1) => {
    const { error } = await supabase!.from("pw_tasks").insert({ type, game: g, ref, label, priority, created_by: "admin", est_requests: type === "sets" ? 1 : 2 });
    setMsg(error ? (/duplicate|unique/.test(error.message) ? "This task is already in the queue." : NEEDS_SQL(error.message)) : `Added: ${label}. It runs in the next hourly run, inside the shared budget.`);
    load();
  };
  const upd = async (id: number, patch: Partial<Task>) => { const { error } = await supabase!.from("pw_tasks").update(patch).eq("id", id); if (error) setErr(error.message); load(); };
  const setPaused = async (paused: boolean) => { await supabase!.from("pw_settings").update({ paused, updated_at: new Date().toISOString() }).eq("id", 1); loadS(); };
  const retryFailed = async () => { const { error } = await supabase!.from("pw_tasks").update({ status: "pending", attempts: 0, next_retry: null }).eq("status", "failed"); setMsg(error ? error.message : "Failed tasks put back into the queue."); load(); };
  if (err) return <p className="text-sale">{err}</p>;
  const pick = sets.find((x) => `${x.game}|${x.pw_set_id}` === setPick);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-surface p-3 text-[13px]">
        {s && (s.paused || !s.auto_sync
          ? <button onClick={() => setPaused(false)} className={button({ size: "sm" })}><LuPlay className="size-4" /> {s.auto_sync ? "Resume synchronization" : "Start (switch on in Settings)"}</button>
          : <button onClick={() => setPaused(true)} className={button({ variant: "outline", size: "sm" })}><LuPause className="size-4" /> Pause synchronization</button>)}
        <select value={game} onChange={(e) => setGame(e.target.value)} aria-label="Game" className="h-8 rounded-[8px] border border-line bg-surface px-2"><option value="">All games</option>{GAMES.map((g) => <option key={g} value={g}>{GAME_LABEL[g]}</option>)}</select>
        <button disabled={!game} onClick={() => add("sets", game, "", `${game}: list of sets`)} className={button({ variant: "outline", size: "sm" })}>Synchronize {game ? GAME_LABEL[game] : "a game"} (set list)</button>
        <button onClick={() => GAMES.forEach((g) => void add("sets", g, "", `${g}: new releases`, 2))} className={button({ variant: "outline", size: "sm" })}>Synchronize new releases</button>
        <button onClick={retryFailed} className={button({ variant: "ghost", size: "sm" })}><LuRefreshCw className="size-4" /> Retry failed tasks</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <select value={setPick} onChange={(e) => setSetPick(e.target.value)} aria-label="Set" className="h-8 max-w-[360px] rounded-[8px] border border-line bg-surface px-2"><option value="">Choose a set to synchronize …</option>{sets.filter((x) => !game || x.game === game).map((x) => <option key={`${x.game}|${x.pw_set_id}`} value={`${x.game}|${x.pw_set_id}`}>{GAME_LABEL[x.game]} · {x.set_code ?? "—"} {x.name} ({x.language ?? "?"})</option>)}</select>
        <button disabled={!pick} onClick={() => pick && add("set_cards", pick.game, pick.pw_set_id, `${pick.game}: cards of ${pick.set_code ?? pick.name}`)} className={button({ size: "sm" })}><LuPlus className="size-4" /> Synchronize this set</button>
        <span className="text-muted">Card pictures and set logos are filled every hour automatically (stocked cards first).</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {["", "pending", "done", "failed", "review", "paused"].map((x) => <button key={x} onClick={() => setStatus(x)} className={cn("rounded-full border px-3 py-1 text-[12.5px] font-semibold", status === x ? "border-brand bg-brand text-on-brand" : "border-line bg-surface")}>{x ? STATUS_LABEL[x] : "All"}</button>)}
      </div>
      {msg && <p className="text-[13px] text-ok">{msg}</p>}
      {!tasks ? <LuLoaderCircle className="size-4 animate-spin" /> : (
        <div className="overflow-x-auto rounded-[12px] border border-line bg-surface">
          <table className="w-full min-w-[980px] text-[12.5px]">
            <thead><tr className="text-left text-[11px] uppercase tracking-wide text-faint"><th className="p-2">Task</th><th>Game</th><th>Set / item</th><th>Priority</th><th>Status</th><th>Progress</th><th className="text-right">Est.</th><th className="text-right">Used</th><th>Created</th><th>Last attempt</th><th>Next retry</th><th>Message</th><th /></tr></thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.id} className="border-t border-line align-top">
                  <td className="p-2 font-semibold">{TYPE_LABEL[t.type] ?? t.type}</td>
                  <td>{GAME_LABEL[t.game] ?? t.game}</td>
                  <td className="max-w-[220px] truncate" title={t.label ?? t.ref}>{t.label ?? t.ref}</td>
                  <td><select value={t.priority} onChange={(e) => upd(t.id, { priority: Number(e.target.value) })} aria-label="Priority" className="h-7 rounded-[6px] border border-line bg-surface">{[1, 2, 3, 4].map((p) => <option key={p} value={p}>{p} – {["critical", "high", "normal", "low"][p - 1]}</option>)}</select></td>
                  <td className={cn(t.status === "failed" && "text-sale", t.status === "done" && "text-ok")}>{STATUS_LABEL[t.status] ?? t.status}</td>
                  <td><div className="h-1.5 w-20 rounded-full bg-sunken"><div className="h-full rounded-full bg-brand" style={{ width: `${t.progress}%` }} /></div></td>
                  <td className="text-right tabular-nums">{t.est_requests ?? "—"}</td>
                  <td className="text-right tabular-nums">{t.used_requests}</td>
                  <td>{fmtDate(t.created_at)}</td><td>{fmtDate(t.last_attempt)}</td><td>{fmtDate(t.next_retry)}</td>
                  <td className="max-w-[220px] text-muted">{t.error}</td>
                  <td className="whitespace-nowrap pr-2">
                    {["pending", "waiting_limit", "failed", "review"].includes(t.status) && <button onClick={() => upd(t.id, { status: "paused" })} title="Pause" className="p-1"><LuPause className="size-4" /></button>}
                    {["paused", "failed", "review"].includes(t.status) && <button onClick={() => upd(t.id, { status: "pending", next_retry: null, attempts: 0 })} title="Resume / retry" className="p-1"><LuPlay className="size-4" /></button>}
                    {!["done", "cancelled", "running"].includes(t.status) && <button onClick={() => confirm("Cancel this task?") && upd(t.id, { status: "cancelled" })} title="Cancel" className="p-1 text-sale"><LuX className="size-4" /></button>}
                  </td>
                </tr>
              ))}
              {!tasks.length && <tr><td colSpan={13} className="p-4 text-center text-muted">No tasks. The hourly run adds them automatically.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type Cov = { game: string; pw_sets: number; pw_sets_matched: number; pw_cards: number; pw_card_total: number | null; our_sets: number; our_cards: number; cards_with_image: number; sets_with_logo: number; last_sync: string | null; langs: string[] | null };
function CoverageTab() {
  const [rows, setRows] = useState<Cov[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [byLang, setByLang] = useState<Record<string, { lang: string; sets: number; cards: number }[]>>({});
  useEffect(() => { supabase?.rpc("pw_coverage").then(({ data, error }) => (error ? setErr(NEEDS_SQL(error.message)) : setRows(data as Cov[]))); }, []);
  const expand = async (g: string) => {
    setOpen(open === g ? null : g);
    if (byLang[g] || !supabase) return;
    const { data } = await supabase.from("pw_sets").select("language,card_count").eq("game", g).limit(5000);
    const m = new Map<string, { sets: number; cards: number }>();
    for (const r of (data ?? []) as { language: string | null; card_count: number | null }[]) { const k = r.language ?? "unknown"; const v = m.get(k) ?? { sets: 0, cards: 0 }; v.sets++; v.cards += r.card_count ?? 0; m.set(k, v); }
    setByLang((x) => ({ ...x, [g]: [...m].map(([lang, v]) => ({ lang, ...v })).sort((a, b) => b.cards - a.cards) }));
  };
  if (err) return <p className="text-sale">{err}</p>;
  if (!rows) return <LuLoaderCircle className="size-4 animate-spin" />;
  const pct = (a: number, b: number | null) => (b ? `${Math.min(100, Math.round((a / b) * 100))} %` : "unknown");
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-muted">“PokéWallet” columns: what the free API lists. Percentages only where PokéWallet gives a total; otherwise “unknown”.</p>
      <div className="overflow-x-auto rounded-[12px] border border-line bg-surface">
        <table className="w-full min-w-[900px] text-[13px]">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-faint"><th className="p-2">Game</th><th className="text-right">PokéWallet sets</th><th className="text-right">…matched to ours</th><th className="text-right">PokéWallet cards stored</th><th className="text-right">Of PokéWallet total</th><th className="text-right">Our sets</th><th className="text-right">Our cards</th><th className="text-right">With picture</th><th className="text-right">Sets with logo</th><th>Last set list</th></tr></thead>
          <tbody>
            {rows.map((r) => (<Fragment key={r.game}>
              <tr className="cursor-pointer border-t border-line hover:bg-tint" onClick={() => void expand(r.game)}>
                <td className="p-2 font-semibold">{open === r.game ? "▾" : "▸"} {GAME_LABEL[r.game] ?? r.game}</td>
                <td className="text-right tabular-nums">{r.pw_sets}</td><td className="text-right tabular-nums">{r.pw_sets_matched}</td>
                <td className="text-right tabular-nums">{r.pw_cards}</td><td className="text-right">{pct(r.pw_cards, r.pw_card_total)}</td>
                <td className="text-right tabular-nums">{r.our_sets}</td><td className="text-right tabular-nums">{r.our_cards}</td>
                <td className="text-right">{r.our_cards ? `${r.cards_with_image} (${pct(r.cards_with_image, r.our_cards)})` : "—"}</td>
                <td className="text-right">{r.our_sets ? `${r.sets_with_logo} (${pct(r.sets_with_logo, r.our_sets)})` : "—"}</td>
                <td>{fmtDate(r.last_sync)}</td>
              </tr>
              {open === r.game && (
                <tr className="bg-canvas"><td colSpan={10} className="p-2">
                  {!byLang[r.game] ? <LuLoaderCircle className="size-4 animate-spin" /> : byLang[r.game].length === 0 ? <span className="text-muted">No set list yet – it arrives with the next hourly run.</span> : (
                    <div className="flex flex-wrap gap-2">{byLang[r.game].map((l) => <span key={l.lang} className="rounded-[8px] bg-surface px-2 py-1 text-[12.5px]"><b>{l.lang}</b> · {l.sets} sets · {l.cards.toLocaleString()} cards</span>)}</div>
                  )}
                </td></tr>
              )}
            </Fragment>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type OurSet = { id: number; game: string; name: string; name_noctaris: string | null; code: string | null; external_id: string; lang: string; region: string; logo_url: string | null };
type Alias = { id: number; game: string; alias: string; lang: string | null; set_id: number };
function SetsTab() {
  const [rows, setRows] = useState<PwSet[] | null>(null);
  const [ours, setOurs] = useState<Map<number, OurSet>>(new Map());
  const [aliases, setAliases] = useState<Alias[]>([]);
  const [err, setErr] = useState("");
  const [f, setF] = useState({ q: "", game: "", lang: "", year: "", sort: "new", match: "" });
  const [open, setOpen] = useState<string | null>(null);
  const [aliasIn, setAliasIn] = useState("");
  const [allOurs, setAllOurs] = useState<OurSet[]>([]);
  // Our products per set (set code/name + language group, as the import reads them) → "affected products".
  const [prods, setProds] = useState<{ id: string; game: string; set_code: string | null; set_name: string | null; card_language: string | null; stock: number; card_id: number | null }[]>([]);
  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const out: typeof prods = [];
      for (let from = 0; ; from += 1000) {
        const { data } = await supabase!.from("products").select("id,game,set_code,set_name,card_language,stock,card_id").in("kind", ["single", "graded"]).neq("status", "archived").range(from, from + 999);
        out.push(...((data ?? []) as typeof prods)); if ((data ?? []).length < 1000) break;
      }
      setProds(out);
    })();
  }, []);
  const nz = (x: string | null | undefined) => String(x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // Built once (set → our products), so filtering, sorting and the list stay fast with thousands of products.
  const bySet = useMemo(() => {
    const out = new Map<number, typeof prods>();
    if (!prods.length || !ours.size) return out;
    const idx = new Map<string, typeof prods>();
    for (const p of prods) for (const k of new Set([nz(p.set_code), nz(p.set_name)])) if (k) { const key = `${p.game}|${langGroup(p.card_language)}|${k}`; idx.set(key, [...(idx.get(key) ?? []), p]); }
    for (const o of ours.values()) {
      const keys = new Set([nz(o.code), nz(o.external_id), nz(o.name), nz(o.name_noctaris), ...aliases.filter((a) => a.set_id === o.id).map((a) => nz(a.alias))].filter(Boolean));
      const g = setGroup(o as never);
      const found = new Map<string, (typeof prods)[number]>();
      for (const k of keys) for (const p of idx.get(`${o.game}|${g}|${k}`) ?? []) found.set(p.id, p);
      if (found.size) out.set(o.id, [...found.values()]);
    }
    return out;
  }, [ours, prods, aliases]); // eslint-disable-line react-hooks/exhaustive-deps
  const productsOf = useCallback((setId: number | null) => (setId ? bySet.get(setId) ?? [] : []), [bySet]);
  const linkCtx = useLinkContext();
  const [rc, setRc] = useState<RecheckReport | { error: string } | { progress: [number, number] } | null>(null);
  // After a mapping change: recheck the products of that set right away (no new Excel upload needed).
  const recheckSet = async (setId: number | null) => {
    const ids = productsOf(setId).map((p) => p.id);
    if (!linkCtx || !supabase || !ids.length) return;
    setRc({ progress: [0, ids.length] });
    try { setRc(await recheckProducts({ ...linkCtx, cache: new Map() }, await loadRecheckProducts(supabase, ids), { source: "manual", onProgress: (a, b) => setRc({ progress: [a, b] }) })); }
    catch (e) { setRc({ error: e instanceof Error ? e.message : String(e) }); }
  };
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from("pw_sets").select("*").limit(5000);
    if (error) return setErr(NEEDS_SQL(error.message));
    setRows(data as PwSet[]);
    const { data: a } = await supabase.from("set_aliases").select("id,game,alias,lang,set_id").limit(5000);
    setAliases((a ?? []) as Alias[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const out: OurSet[] = [];
      for (let from = 0; ; from += 1000) { const { data } = await supabase!.from("tcg_sets").select("id,game,name,name_noctaris,names,code,external_id,lang,region,logo_url").order("id").range(from, from + 999); out.push(...((data ?? []) as OurSet[])); if ((data ?? []).length < 1000) break; }
      setAllOurs(out); setOurs(new Map(out.map((s) => [s.id, s])));
    })();
  }, []);
  const shown = useMemo(() => (rows ?? []).filter((r) => {
    const q = f.q.toLowerCase();
    if (q && !matchesSearch([`${r.name} ${r.set_code ?? ""} ${r.pw_set_id}`], q) && !aliases.some((a) => a.set_id === r.set_id && matchesSearch(a.alias, q))) return false;
    if (f.game && r.game !== f.game) return false;
    if (f.lang && (r.language ?? "") !== f.lang) return false;
    if (f.year && !(r.release_date ?? "").startsWith(f.year)) return false;
    if (f.match === "yes" && !r.set_id) return false;
    if (f.match === "no" && r.set_id) return false;
    if (f.match === "manual" && r.match_status !== "manual") return false;
    if (f.match === "ambiguous" && r.match_status !== "ambiguous") return false;
    if (f.match === "promo" && !/promo|black star|-p$|^svp|^swshp|^smp|^xyp/i.test(`${r.name} ${r.set_code ?? ""}`)) return false;
    if (f.match === "stock" && !productsOf(r.set_id).some((p) => p.stock > 0)) return false;
    if (f.match === "unlinked" && !productsOf(r.set_id).some((p) => !p.card_id)) return false;
    return true;
  }).sort((a, b) => f.sort === "products" ? productsOf(b.set_id).length - productsOf(a.set_id).length
    : (f.sort === "new" ? -1 : 1) * String(a.release_date ?? "").localeCompare(String(b.release_date ?? ""))), [rows, f, aliases, productsOf]);
  const setMap = async (r: PwSet, setId: number | null) => {
    if (setId && !confirm("Save this mapping as checked? Automatic runs will never change it. The products of this set are rechecked right after.")) return;
    const { error } = await supabase!.from("pw_sets").update({ set_id: setId, match_status: setId ? "manual" : "none" }).eq("game", r.game).eq("pw_set_id", r.pw_set_id);
    if (error) setErr(error.message); else { void load(); void recheckSet(setId ?? r.set_id); }
  };
  const addAlias = async (r: PwSet) => {
    if (!aliasIn.trim() || !r.set_id) return;
    const { error } = await supabase!.from("set_aliases").insert({ game: r.game, alias: aliasIn.trim(), set_id: r.set_id });
    if (error) setErr(/duplicate|unique/.test(error.message) ? "This alias exists already." : error.message); else { setAliasIn(""); void load(); }
  };
  const delAlias = async (id: number) => { if (!confirm("Remove this alias?")) return; await supabase!.from("set_aliases").delete().eq("id", id); void load(); };
  const sync = async (r: PwSet) => { const { error } = await supabase!.from("pw_tasks").insert({ type: "set_cards", game: r.game, ref: r.pw_set_id, label: `${r.game}: cards of ${r.set_code ?? r.name}`, priority: 1, created_by: "admin", est_requests: 2 }); setErr(error ? (/duplicate|unique/.test(error.message) ? "Already in the queue." : error.message) : ""); };
  const [imp, setImp] = useState<string>("");
  const importJson = async (file: File | undefined) => {
    if (!file || !supabase) return;
    setImp("Reading …");
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("File is larger than 5 MB.");
      const json = JSON.parse(await file.text()) as MappingFile;
      setImp("Matching PokéWallet sets to our sets (code + language) …");
      const r = await importMapping(supabase, json, allOurs as never);
      setImp(`Imported ${r.sets} PokéWallet sets: ${r.matched} matched, ${r.kept} kept (locked as checked), ${r.ambiguous} with several possible sets, ${r.none} without our set. Aliases: ${r.aliasesAdded} added, ${r.aliasesUpdated} updated.${r.problems.length ? ` ${r.problems.length} entries skipped: ${r.problems.slice(0, 3).join("; ")}` : ""}`);
      void load();
    } catch (e) { setImp(`Not imported: ${(e as Error).message}`); }
  };
  const lock = async (r: PwSet) => {
    const { error } = await supabase!.from("pw_sets").update({ match_status: "manual" }).eq("game", r.game).eq("pw_set_id", r.pw_set_id);
    if (error) setErr(error.message); else void load();
  };
  const exportCsv = () => {
    const head = ["game", "pokewallet_set_id", "official_set_code", "set_name", "language", "release_date", "card_count", "noctaris_set_id", "noctaris_set_code", "noctaris_set_name", "aliases"];
    const esc = (v: unknown) => { const t = String(v ?? ""); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const lines = shown.map((r) => { const o = r.set_id ? ours.get(r.set_id) : null; return [r.game, r.pw_set_id, r.set_code, r.name, r.language, r.release_date, r.card_count, r.set_id, o ? o.code ?? o.external_id : "", o ? o.name_noctaris || o.name : "", aliases.filter((a) => a.set_id === r.set_id).map((a) => a.alias).join(", ")].map(esc).join(";"); });
    const blob = new Blob(["﻿" + [head.join(";"), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `noctaris-sets-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  if (err && !rows) return <p className="text-sale">{err}</p>;
  if (!rows) return <LuLoaderCircle className="size-4 animate-spin" />;
  const years = [...new Set(rows.map((r) => (r.release_date ?? "").slice(0, 4)).filter(Boolean))].sort().reverse();
  const langs = [...new Set(rows.map((r) => r.language ?? "").filter(Boolean))].sort();
  return (
    <div className="space-y-3">
      {err && <p className="text-[13px] text-sale">{err}</p>}
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
        <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Set name, code or alias" aria-label="Search sets" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px] lg:col-span-2" />
        <select value={f.game} onChange={(e) => setF({ ...f, game: e.target.value })} aria-label="Game" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All games</option>{GAMES.map((g) => <option key={g} value={g}>{GAME_LABEL[g]}</option>)}</select>
        <select value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })} aria-label="Language" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All languages</option>{langs.map((l) => <option key={l}>{l}</option>)}</select>
        <select value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })} aria-label="Release year" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All years</option>{years.map((y) => <option key={y}>{y}</option>)}</select>
        <select value={f.match} onChange={(e) => setF({ ...f, match: e.target.value })} aria-label="Matched" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="">All mappings</option><option value="yes">Mapped</option><option value="manual">Checked by you (locked)</option><option value="no">Not mapped</option><option value="ambiguous">Several sets fit</option><option value="promo">Promo sets</option><option value="stock">With our products in stock</option><option value="unlinked">With unlinked products</option></select>
        <select value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} aria-label="Sort" className="h-9 rounded-[8px] border border-line bg-surface px-2 text-[13px]"><option value="new">Newest first</option><option value="old">Oldest first</option><option value="products">Most of our products first</option></select>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="text-muted">{shown.length} of {rows.length} sets</span>
        <label className={cn(button({ size: "sm" }), "ml-auto cursor-pointer", !allOurs.length && "pointer-events-none opacity-60")}>
          <LuUpload className="size-4" /> Import set mapping (JSON)
          <input type="file" accept=".json,application/json" className="sr-only" disabled={!allOurs.length} onChange={(e) => { void importJson(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <button onClick={exportCsv} className={button({ variant: "outline", size: "sm" })}><LuDownload className="size-4" /> Export as CSV (opens in Excel)</button>
      </div>
      {imp && <p className="rounded-[10px] bg-sunken px-3 py-2 text-[13px]">{imp}</p>}
      {rc && <RecheckSummary r={rc} />}
      <p className="text-[12px] text-muted">Matching is language-strict: Japanese PokéWallet sets only match our Japanese sets, English only English (international), Chinese only Chinese. Re-importing updates; sets you locked as checked are never changed.</p>
      {rows.length === 0 && <p className="rounded-[12px] border border-line bg-surface p-4 text-[13px] text-muted">No PokéWallet set lists yet – the hourly run loads them first (one request per game).</p>}
      <ul className="divide-y divide-line rounded-[12px] border border-line bg-surface">
        {shown.slice(0, 400).map((r) => {
          const k = `${r.game}|${r.pw_set_id}`;
          const o = r.set_id ? ours.get(r.set_id) : null;
          return (
            <li key={k} className="p-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                {o?.logo_url ? <img src={o.logo_url} alt="" loading="lazy" className="h-6 w-14 object-contain" /> : <span className="h-6 w-14 rounded bg-sunken" />}
                <b>{r.name}</b><span className="text-muted">{GAME_LABEL[r.game]} · {r.set_code ?? "no code"} · {r.language ?? "?"} · {r.release_date ?? "no date"} · {r.card_count ?? "?"} cards · PokéWallet id {r.pw_set_id}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-bold", r.match_status === "manual" ? "bg-ok/15 text-ok" : r.set_id ? "bg-low/15 text-low" : r.match_status === "ambiguous" ? "bg-brand/10 text-link" : "bg-sunken text-muted")}>{r.set_id ? `→ ${o ? o.name_noctaris || o.name : r.set_id} · ${r.match_status === "manual" ? "verified" : "needs review"}` : r.match_status === "ambiguous" ? "ambiguous – several of our sets fit" : "unmapped"}</span>
                {(() => { const ps = productsOf(r.set_id); return ps.length ? <span className="text-[12px] text-muted">{ps.length} of our products · {ps.filter((p) => !p.card_id).length} unlinked</span> : null; })()}
                <button onClick={() => setOpen(open === k ? null : k)} className={cn(button({ variant: "ghost", size: "sm" }), "ml-auto")}>{open === k ? "Close" : "Details"}</button>
              </div>
              {open === k && (
                <div className="mt-2 space-y-2 rounded-[10px] bg-canvas p-2.5">
                  <label className="flex flex-wrap items-center gap-2">Our set:
                    <select value={r.set_id ?? ""} onChange={(e) => void setMap(r, e.target.value ? Number(e.target.value) : null)} className="h-8 max-w-[420px] rounded-[8px] border border-line bg-surface px-2">
                      <option value="">— not matched —</option>
                      {allOurs.filter((s) => s.game === r.game).map((s) => <option key={s.id} value={s.id}>{s.name_noctaris || s.name} · {s.code ?? s.external_id} · {s.lang}</option>)}
                    </select>
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">Aliases:
                    {aliases.filter((a) => a.set_id === r.set_id && r.set_id).map((a) => <span key={a.id} className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5">{a.alias}{a.lang ? ` (${a.lang})` : ""}<button onClick={() => void delAlias(a.id)} aria-label={`Remove alias ${a.alias}`}><LuX className="size-3.5" /></button></span>)}
                    {r.set_id ? (<><input value={aliasIn} onChange={(e) => setAliasIn(e.target.value)} placeholder="e.g. SV10" aria-label="New alias" className="h-8 w-28 rounded-[8px] border border-line bg-surface px-2" /><button onClick={() => void addAlias(r)} className={button({ variant: "outline", size: "sm" })}><LuPlus className="size-4" /> Add alias</button></>) : <span className="text-muted">Match the set first.</span>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {r.set_id && r.match_status !== "manual" && <button onClick={() => void lock(r)} className={button({ variant: "outline", size: "sm" })}>Lock as checked</button>}
                    {r.set_id && productsOf(r.set_id).length > 0 && <button onClick={() => void recheckSet(r.set_id)} className={button({ variant: "outline", size: "sm" })}>Recheck {productsOf(r.set_id).length} products</button>}
                    <button onClick={() => void sync(r)} className={button({ size: "sm" })}><LuRefreshCw className="size-4" /> Synchronize this set</button>
                    {r.set_id && <button onClick={() => navigate(`/karten/set/${r.set_id}`)} className={button({ variant: "ghost", size: "sm" })}>View cards</button>}
                    <span className="text-muted">Cards stored: {r.cards_synced_at ? fmtDate(r.cards_synced_at) : "not yet"}</span>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CacheTab({ go }: { go: (t: Tab, extra?: string) => void }) {
  const { o, err } = useOverview();
  const { s } = useSettings();
  const [expired, setExpired] = useState<number | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!supabase || !s) return;
    supabase.from("pw_sets").select("game", { count: "exact", head: true }).lt("checked_at", new Date(Date.now() - s.meta_days * 864e5).toISOString()).then(({ count }) => setExpired(count ?? 0));
  }, [s]);
  const refresh = async () => {
    if (!confirm("Queue a fresh set list for every game whose list is older than the cache time? This uses 1 request per game, inside the budget.")) return;
    for (const g of s?.games ?? []) await supabase!.from("pw_tasks").insert({ type: "sets", game: g, ref: "", label: `${g}: refresh set list`, priority: 2, created_by: "admin", est_requests: 1 });
    setMsg("Refresh queued for the next hourly run.");
  };
  const recheckFailed = async () => { const { error } = await supabase!.from("card_image_map").update({ checked_at: "2000-01-01T00:00:00Z" }).eq("provider", "pokewallet").in("match_status", ["not_found", "error"]).eq("locked", false); setMsg(error ? error.message : "Missing/failed pictures will be asked again in the next runs (stocked cards first)."); };
  if (err) return <p className="text-sale">{err}</p>;
  if (!o) return <LuLoaderCircle className="size-4 animate-spin" />;
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
        <Stat k="Pictures stored from PokéWallet" v={o.images_stored.toLocaleString()} />
        <Stat k="Picture storage used" v={`${(o.image_bytes / 1048576).toFixed(1)} MB`} />
        <Stat k="PokéWallet cards in the database" v={o.pw_cards.toLocaleString()} />
        <Stat k="PokéWallet set lists older than cache time" v={expired ?? "…"} />
        <Stat k="Cards without picture" v={o.cards_no_image.toLocaleString()} onClick={() => go("images")} />
        <Stat k="Duplicate downloads prevented" v={<span className="text-[13px]">one file per card + size; existing pictures are never downloaded again</span>} />
        <Stat k="Cache hit rate" v={<span className="text-[13px]">100 % of shop pages (database only)</span>} />
        <Stat k="Last sync run" v={fmtDate(o.state?.last_run_at)} />
      </dl>
      <div className="flex flex-wrap gap-2">
        <button onClick={refresh} className={button({ variant: "outline", size: "sm" })}><LuRefreshCw className="size-4" /> Refresh expired set lists</button>
        <button onClick={recheckFailed} className={button({ variant: "outline", size: "sm" })}><LuRefreshCw className="size-4" /> Recheck missing / failed pictures</button>
      </div>
      <p className="flex gap-1.5 text-[12.5px] text-muted"><LuCircleAlert className="mt-0.5 size-4 shrink-0" /> There is no “clear all cache” on purpose: rebuilding the catalogue would take weeks of the free budget. Stored data is kept when PokéWallet is offline.</p>
      {msg && <p className="text-[13px] text-ok">{msg}</p>}
    </div>
  );
}

function SettingsTab() {
  const { s, setS, err, load } = useSettings();
  const { o } = useOverview();
  const [msg, setMsg] = useState("");
  if (err) return <p className="text-sale">{err}</p>;
  if (!s) return <LuLoaderCircle className="size-4 animate-spin" />;
  const over = s.bg_hour + s.admin_hour > FREE.hour || s.bg_day + s.admin_day > FREE.day;
  const dayFit = s.bg_day < s.bg_hour * (24 * 60 / s.interval_min) ? `The hourly budget alone would allow ${s.bg_hour * (24 * 60 / s.interval_min)} a day – the daily budget (${s.bg_day}) stops it earlier, as intended.` : "";
  const save = async () => {
    if (over) return;
    const { error } = await supabase!.from("pw_settings").update({ ...s, market_prices: false, updated_at: new Date().toISOString() }).eq("id", 1);
    setMsg(error ? error.message : "Saved."); load();
  };
  const num = (k: keyof Settings, label: string, min: number, max: number, help?: string) => (
    <label className="block text-[13px]"><span className="font-semibold">{label}</span>
      <input type="number" min={min} max={max} value={Number(s[k])} onChange={(e) => setS({ ...s, [k]: Math.max(min, Math.min(max, Number(e.target.value) || 0)) })} className="mt-1 h-9 w-full rounded-[8px] border border-line bg-surface px-2" />
      {help && <span className="mt-0.5 block text-[11.5px] text-muted">{help}</span>}
    </label>
  );
  const chk = (k: keyof Settings, label: string, help?: string, disabled = false) => (
    <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" disabled={disabled} checked={Boolean(s[k])} onChange={(e) => setS({ ...s, [k]: e.target.checked })} className="mt-0.5" /><span><b>{label}</b>{help && <span className="block text-[11.5px] text-muted">{help}</span>}</span></label>
  );
  const toggleList = (k: "games" | "langs", v: string) => setS({ ...s, [k]: s[k].includes(v) ? s[k].filter((x) => x !== v) : [...s[k], v] });
  const PRIO = { stock_unlinked: "In stock, not linked", stock_no_image: "In stock, no picture", set_logos: "Set logos", sets: "Set lists / new releases", sealed: "Sealed pictures", set_cards: "Cards of matched sets", catalogue: "Rest of the catalogue" } as Record<string, string>;
  const keyStatus = o?.state?.key_status;
  return (
    <div className="max-w-[920px] space-y-4">
      <section className="rounded-[12px] border border-line bg-surface p-4 text-[13px]">
        <b>API key:</b>{" "}
        {keyStatus === "ok" ? <span className="text-ok">configured and working</span> : keyStatus === "invalid" ? <span className="text-sale">configured but refused – check it</span> : keyStatus === "missing" ? <span className="text-sale">not configured</span> : <span className="text-muted">not checked yet</span>}
        <span className="block text-muted">The key lives only in GitHub → Settings → Secrets and variables → Actions → POKEWALLET_API_KEY. It is never shown here or sent to the browser.</span>
      </section>
      <section className="grid gap-3 rounded-[12px] border border-line bg-surface p-4 sm:grid-cols-2">
        {chk("auto_sync", "Automatic synchronization", "Hourly GitHub job.")}
        {chk("paused", "Paused", "Stops the job until you resume it.")}
        <label className="block text-[13px]"><span className="font-semibold">Interval</span>
          <select value={s.interval_min} onChange={(e) => setS({ ...s, interval_min: Number(e.target.value) })} className="mt-1 h-9 w-full rounded-[8px] border border-line bg-surface px-2">{[60, 120, 180, 360, 720, 1440].map((m) => <option key={m} value={m}>every {m >= 120 ? `${m / 60} hours` : "hour"}</option>)}</select>
        </label>
        <div />
        {num("bg_hour", "Background requests per hour", 0, 100)}
        {num("bg_day", "Background requests per day", 0, 1000)}
        {num("admin_hour", "Reserve for admin/customer per hour", 0, 100, "Kept free; nothing uses it until live look-ups are added.")}
        {num("admin_day", "Reserve for admin/customer per day", 0, 1000)}
        <p className={cn("text-[12.5px] sm:col-span-2", over ? "font-bold text-sale" : "text-muted")}>
          {over ? `Too much: ${s.bg_hour + s.admin_hour}/hour and ${s.bg_day + s.admin_day}/day – the free plan allows 100/hour and 1,000/day in total.` : `Total: ${s.bg_hour + s.admin_hour}/100 per hour, ${s.bg_day + s.admin_day}/1,000 per day.`} {dayFit}
        </p>
        {num("meta_days", "Set lists are refreshed after (days)", 1, 365)}
        {num("retry_hours", "Retry failed tasks after (hours, doubles each time)", 1, 168)}
        {num("max_attempts", "Give up after attempts", 1, 20)}
      </section>
      <section className="space-y-2 rounded-[12px] border border-line bg-surface p-4">
        <b className="text-[13px]">Synchronization priorities (1 = first)</b>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(PRIO).map(([k, l]) => (
            <label key={k} className="flex items-center justify-between gap-2 text-[13px]">{l}
              <select value={s.priorities[k] ?? 3} onChange={(e) => setS({ ...s, priorities: { ...s.priorities, [k]: Number(e.target.value) } })} className="h-8 rounded-[8px] border border-line bg-surface px-2">{[1, 2, 3, 4].map((p) => <option key={p} value={p}>{p}</option>)}</select>
            </label>
          ))}
        </div>
      </section>
      <section className="space-y-2 rounded-[12px] border border-line bg-surface p-4 text-[13px]">
        <b>Games</b>
        <div className="flex flex-wrap gap-3">{GAMES.map((g) => <label key={g} className="flex items-center gap-1.5"><input type="checkbox" checked={s.games.includes(g)} onChange={() => toggleList("games", g)} />{GAME_LABEL[g]}</label>)}</div>
        <b className="block pt-2">Pokémon languages</b>
        <div className="flex flex-wrap gap-3">{["en", "ja", "de", "fr", "it", "es", "pt", "ko", "zh-tw", "zh-cn", "th", "id"].map((l) => <label key={l} className="flex items-center gap-1.5"><input type="checkbox" checked={s.langs.includes(l)} onChange={() => toggleList("langs", l)} />{l}</label>)}</div>
      </section>
      <section className="grid gap-3 rounded-[12px] border border-line bg-surface p-4 sm:grid-cols-2">
        {chk("sync_new_sets", "Synchronize new sets")}
        {chk("sync_images", "Synchronize missing pictures and set logos")}
        {chk("sync_sealed", "Pictures for linked sealed products", "Only for products without own pictures.")}
        {chk("market_prices", "Market prices", "Always off – Noctaris uses its own selling prices.", true)}
        {chk("legacy_sources", "Old data sources still on", "TCGdex, CardCorpus, pokemontcg.io data, PokéAPI, Scryfall, YGOPRODeck, OPTCG, Lorcast, digimoncard.io, Riftcodex. Switch off only after checking Database coverage – then PokéWallet is the only source.")}
      </section>
      <div className="flex items-center gap-3">
        <button disabled={over} onClick={() => void save()} className={button({ size: "sm" })}>Save settings</button>
        {msg && <span className="text-[13px] text-ok">{msg}</span>}
      </div>
    </div>
  );
}
