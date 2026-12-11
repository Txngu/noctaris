import { useCallback, useEffect, useState } from "react";
import { LuCheck, LuCircleAlert, LuImage, LuLoaderCircle, LuLock, LuLockOpen, LuRefreshCw, LuShieldCheck, LuShieldOff, LuUpload } from "react-icons/lu";
import { Link, navigate } from "../../../lib/router";
import { usePokedex } from "../../../data/pokedex";
import { supabase } from "../../../lib/supabase";
import { button } from "../../../components/ui/Button";
import { CardImage } from "../../../components/ui/CardImage";
import { cn } from "../../../lib/cn";
import { displaySetName, displayCardName } from "../../../lib/displayName";

/**
 * Admin → Card pictures. Picture providers (pictures and set logos only – never prices):
 * switch approved providers on/off, see the last run and remaining requests, check unsure matches,
 * and take back a wrong picture. Keys are never shown here – they live in GitHub Secrets.
 */
type Provider = {
  id: string; name: string; enabled: boolean; priority: number; commercial_ok: boolean; games: string[]; resolutions: string[]; languages: string[];
  set_logos: boolean; attribution: string | null; licence_note: string | null; limits_note: string | null;
  last_run_at: string | null; last_status: string | null; last_error: string | null; quota: { hour_left?: number | null; day_left?: number | null; used_this_run?: number; at?: string };
};
type Counts = { provider: string; matched: number; manual: number; ambiguous: number; not_found: number; errors: number; localized: number; set_logos: number; sets_ambiguous: number; storage_mb: number };
type Cand = { id: string; name: string; number?: string; code?: string | null; date?: string | null };
type CardRow = { id: number; card_id: number; provider: string; image_lang: string; match_status: string; candidates: Cand[] | null; low_url: string | null; high_url?: string | null; locked: boolean; checked_at: string; updated_at?: string | null; card?: { name: string; names?: Record<string, string> | null; number: string | null; image_small: string | null; image_note: string | null; set?: { name: string; name_noctaris: string | null; region: string | null } } };
type SetRow = { id: number; set_id: number; provider: string; match_status: string; candidates: Cand[] | null; set?: { name: string; name_noctaris: string | null; code: string | null; region: string | null; release_date: string | null } };

type Stats = Record<string, number> & { last_runs?: { source: string; started_at: string; finished_at: string | null; ok: boolean | null; message: string | null }[] };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "never");
const OLD = "2000-01-01T00:00:00Z"; // makes the next run look at it again

/** Statistics you can click: they open the list of exactly these items. */
const STAT_LINKS: Record<string, string> = {
  "In stock, not linked to a card": "/admin?tab=linking",
  "Without a picture": "/admin?tab=images",
  "In stock but no picture": "/admin?tab=images",
  "Sets without logo": "/admin?tab=setimages",
};

export function ImageProviders() {
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [counts, setCounts] = useState<Counts[]>([]);
  const [cards, setCards] = useState<CardRow[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const dex = usePokedex();
  const [sets, setSets] = useState<SetRow[]>([]);
  const [recent, setRecent] = useState<CardRow[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return setErr("Not connected");
    const [p, c, a, s, r] = await Promise.all([
      supabase.from("image_providers").select("*").order("priority"),
      supabase.rpc("image_review_counts"),
      supabase.from("card_image_map").select("id,card_id,provider,image_lang,match_status,candidates,low_url,locked,checked_at,card:tcg_cards(name,names,number,image_small,image_note,set:tcg_sets(name,name_noctaris,region))").eq("match_status", "ambiguous").eq("locked", false).order("checked_at", { ascending: false }).limit(60),
      supabase.from("set_image_map").select("id,set_id,provider,match_status,candidates,set:tcg_sets(name,name_noctaris,code,region,release_date)").eq("match_status", "ambiguous").eq("locked", false).limit(60),
      supabase.from("card_image_map").select("id,card_id,provider,image_lang,match_status,candidates,low_url,high_url,locked,checked_at,card:tcg_cards(name,names,number,image_small,image_note,set:tcg_sets(name,name_noctaris,region))").not("low_url", "is", null).order("checked_at", { ascending: false }).limit(24),
    ]);
    supabase.rpc("image_stats").then(({ data }) => setStats((data as Stats) ?? null));
    if (p.error) return setErr(/image_providers/.test(p.error.message) ? "Run supabase/shop13.sql in Supabase first." : p.error.message);
    setProviders(p.data as Provider[]);
    setCounts((c.data as Counts[]) ?? []);
    setCards((a.data as unknown as CardRow[]) ?? []);
    setSets((s.data as unknown as SetRow[]) ?? []);
    setRecent((r.data as unknown as CardRow[]) ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const flash = (m: string) => { setMsg(m); window.setTimeout(() => setMsg(""), 3500); };
  const run = async (key: string, fn: () => Promise<{ error: { message: string } | null }>, ok: string) => {
    setBusy(key);
    const { error } = await fn();
    setBusy(null);
    if (error) return flash(`Not saved: ${error.message}`);
    flash(ok);
    void load();
  };

  const toggle = (p: Provider) => run(`p-${p.id}`, async () => supabase!.from("image_providers").update({ enabled: !p.enabled }).eq("id", p.id), p.enabled ? `${p.name} switched off` : `${p.name} switched on`);
  const priority = (p: Provider, v: number) => run(`pr-${p.id}`, async () => supabase!.from("image_providers").update({ priority: v }).eq("id", p.id), "Order saved");
  // Picking a candidate: the next run downloads exactly that picture; the choice is locked against automatic changes.
  const pickCard = (r: CardRow, c: Cand | null) => run(`c-${r.id}`, async () => supabase!.from("card_image_map").update(c ? { external_id: c.id, match_status: "manual", locked: true, checked_at: OLD, error: null } : { match_status: "not_found", locked: true }).eq("id", r.id), c ? "Saved – the picture comes with the next run" : "Marked: no matching picture");
  const pickSet = (r: SetRow, c: Cand | null) => run(`s-${r.id}`, async () => supabase!.from("set_image_map").update(c ? { external_set_id: c.id, match_status: "manual", locked: true, checked_at: OLD, error: null } : { match_status: "not_found", locked: true }).eq("id", r.id), c ? "Saved – the logo comes with the next run" : "Marked: no matching set");
  // Report incorrect picture: the provider's link is removed from this card (only if it is still the provider's picture –
  // an uploaded picture stays), that provider picture id is remembered as wrong and never assigned to this card again,
  // and the next run may look for another match. Storage files are kept (they could be used elsewhere).
  const wrong = (r: CardRow) => run(`w-${r.id}`, async () => supabase!.rpc("image_reject", { p_map: r.id }), "Removed from this card – this picture will not be assigned again");
  // Lock = checked by you: automatic runs never change this picture. Unlock lets them update it again.
  const lock = (r: CardRow, v: boolean) => run(`l-${r.id}`, async () => supabase!.rpc("image_lock", { p_map: r.id, p_locked: v }), v ? "Locked as checked" : "Unlocked");

  if (err) return <p className="rounded-[8px] bg-sale/10 px-3 py-2 text-[14px] text-sale">{err}</p>;
  if (!providers) return <div className="h-40 animate-pulse rounded-tile bg-sunken" />;

  return (
    <div className="space-y-6">
      <div className="rounded-tile border border-line bg-surface p-4 text-[14px] leading-relaxed">
        <p className="flex items-center gap-2 font-bold"><LuImage className="size-[18px]" /> Card pictures and set logos from picture providers</p>
        <p className="mt-1 text-muted">
          Used <b>only for pictures</b> – never for prices. They fill what is missing: set logos, card pictures, and German/French/… pictures
          of cards we sell. Pictures you uploaded yourself are never replaced. The update runs every 3 hours (GitHub → Actions → Card pictures).
          Keys are only in GitHub Secrets, never here.
        </p>
        {msg && <p role="status" className="mt-2 font-semibold text-ok">{msg}</p>}
      </div>

      {stats && (
        <section className="rounded-tile border border-line bg-surface p-4">
          <h2 className="mb-2 text-[16px] font-bold">Picture coverage (Pokémon card database)</h2>
          <dl className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
            {([
              ["Cards", stats.cards],
              ["With a picture", stats.with_picture],
              ["Without a picture", stats.without_picture],
              ["…of these Japanese", stats.without_picture_ja],
              ["Large (high-res) picture", stats.high_res],
              ["Borrowed from another language", stats.borrowed],
              ["Uploaded by you", stats.uploaded],
              ["German/French/… pictures", stats.localized],
              ["In stock but no picture", stats.stocked_without_picture],
              ["In stock, not linked to a card", stats.stocked_unlinked],
              ["Marked incorrect", stats.rejected],
              ["Locked as checked", stats.locked],
              ["Sets", stats.sets],
              ["Sets without logo", stats.sets_without_logo],
              ["…of these Japanese", stats.sets_without_logo_ja],
              ["Sets matched to PokéWallet", stats.sets_matched],
            ] as [string, number][]).map(([k, v], i) => (
              STAT_LINKS[k] ? (
                <button key={i} onClick={() => navigate(STAT_LINKS[k])} title="Show these" className="rounded-[8px] bg-sunken px-2.5 py-2 text-left ring-brand/40 hover:bg-tint hover:ring-1">
                  <dt className="text-muted">{k} <span className="text-link">→</span></dt><dd className="text-[16px] font-bold tabular-nums text-link">{(v ?? 0).toLocaleString()}</dd>
                </button>
              ) : (
                <div key={i} className="rounded-[8px] bg-sunken px-2.5 py-2"><dt className="text-muted">{k}</dt><dd className="text-[16px] font-bold tabular-nums">{(v ?? 0).toLocaleString()}</dd></div>
              )
            ))}
          </dl>
          {!!stats.last_runs?.length && (
            <details className="mt-3 text-[13px]">
              <summary className="cursor-pointer font-semibold">Last picture runs</summary>
              <ul className="mt-1 space-y-0.5 text-muted">
                {stats.last_runs.map((r) => <li key={r.started_at}>{when(r.started_at)} · {r.source} · {r.ok === false ? <span className="text-sale">failed</span> : r.finished_at ? "ok" : "running"}{r.message ? ` · ${r.message}` : ""}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      <section>
        <h2 className="mb-2 text-[16px] font-bold">Providers</h2>
        <ul className="space-y-3">
          {providers.map((p) => {
            const c = counts.find((x) => x.provider === p.id);
            return (
              <li key={p.id} className="rounded-tile border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-[16px] font-bold">{p.name}</p>
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-bold", p.enabled ? "bg-ok/15 text-ok" : "bg-sunken text-muted")}>{p.enabled ? "Active" : "Off"}</span>
                  <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-bold", p.commercial_ok ? "bg-ok/10 text-ok" : "bg-sale/10 text-sale")}>
                    {p.commercial_ok ? <LuShieldCheck className="size-3.5" /> : <LuShieldOff className="size-3.5" />}{p.commercial_ok ? "Shop use allowed" : "Not approved for a shop"}
                  </span>
                  <span className="ml-auto flex items-center gap-2 text-[13px]">
                    Order
                    <input type="number" min={1} max={999} defaultValue={p.priority} onBlur={(e) => Number(e.target.value) !== p.priority && priority(p, Number(e.target.value))} className="h-8 w-16 rounded-[7px] border border-line bg-surface px-2" />
                    <button
                      onClick={() => toggle(p)}
                      disabled={busy === `p-${p.id}` || (!p.commercial_ok && !p.enabled)}
                      title={!p.commercial_ok ? "Can only be switched on after its licence for a shop is confirmed" : undefined}
                      className={button({ variant: p.enabled ? "outline" : "primary", size: "sm" })}
                    >
                      {busy === `p-${p.id}` ? <LuLoaderCircle className="size-4 animate-spin" /> : p.enabled ? "Switch off" : "Switch on"}
                    </button>
                  </span>
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
                  <div><dt className="inline font-semibold">Games: </dt><dd className="inline text-muted">{p.games.join(", ") || "–"}</dd></div>
                  <div><dt className="inline font-semibold">Sizes: </dt><dd className="inline text-muted">{p.resolutions.join(" + ") || "–"}</dd></div>
                  <div><dt className="inline font-semibold">Picture languages: </dt><dd className="inline text-muted">{p.languages.join(", ").toUpperCase().replace("JA", "JP") || "–"}</dd></div>
                  <div><dt className="inline font-semibold">Set logos: </dt><dd className="inline text-muted">{p.set_logos ? "yes" : "no"}</dd></div>
                  <div className="sm:col-span-2"><dt className="inline font-semibold">Licence: </dt><dd className="inline text-muted">{p.licence_note}</dd></div>
                  <div className="sm:col-span-2"><dt className="inline font-semibold">Limits: </dt><dd className="inline text-muted">{p.limits_note}</dd></div>
                  {p.attribution && <div className="sm:col-span-2"><dt className="inline font-semibold">Credit in the footer: </dt><dd className="inline text-muted">“{p.attribution}”</dd></div>}
                  <div><dt className="inline font-semibold">Last run: </dt><dd className="inline text-muted">{when(p.last_run_at)}{p.last_status ? ` · ${p.last_status}` : ""}</dd></div>
                  {(p.quota?.hour_left != null || p.quota?.day_left != null) && (
                    <div><dt className="inline font-semibold">Requests left: </dt><dd className="inline text-muted">{p.quota.hour_left ?? "?"} this hour · {p.quota.day_left ?? "?"} today ({p.quota.used_this_run ?? 0} used in last run)</dd></div>
                  )}
                  {p.last_error && <div className="sm:col-span-2 text-sale"><dt className="inline font-semibold">Last problem: </dt><dd className="inline">{p.last_error}</dd></div>}
                </dl>
                {c && (c.matched + c.manual + c.ambiguous + c.not_found + c.set_logos > 0) && (
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-[13px]">
                    <span><b>{c.matched + c.manual}</b> cards matched</span>
                    <span><b>{c.localized}</b> localized pictures</span>
                    <span><b>{c.set_logos}</b> set logos</span>
                    <span className={c.ambiguous + c.sets_ambiguous ? "text-sale" : ""}><b>{c.ambiguous + c.sets_ambiguous}</b> to check</span>
                    <span><b>{c.not_found}</b> not available</span>
                    <span><b>{c.storage_mb}</b> MB stored</span>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2 className="mb-1 text-[16px] font-bold">Sets to check ({sets.length})</h2>
        <p className="mb-2 text-[13px] text-muted">The provider has several sets that could be this one. Pick the right one – nothing is used until you do.</p>
        {!sets.length && <p className="rounded-tile border border-line bg-surface p-4 text-[14px] text-muted"><LuCheck className="mr-1 inline size-4 text-ok" />Nothing to check.</p>}
        <ul className="space-y-2">
          {sets.map((r) => (
            <li key={r.id} className="rounded-tile border border-line bg-surface p-3 text-[13.5px]">
              <p className="font-semibold">{displaySetName(r.set)} <span className="font-normal text-muted">· {r.set?.code ?? "–"} · {r.set?.region === "as" ? "JP" : "EU"} · {r.set?.release_date ?? "?"}</span></p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(r.candidates ?? []).map((c) => (
                  <button key={c.id} onClick={() => pickSet(r, c)} disabled={busy === `s-${r.id}`} className="rounded-[8px] border border-line px-2.5 py-1.5 text-left hover:border-brand/50 hover:bg-brand/5">
                    {displaySetName({ name: c.name, code: c.code })} <span className="text-muted">· {c.code ?? "–"} · {c.date ?? "?"}</span>
                  </button>
                ))}
                <button onClick={() => pickSet(r, null)} className="rounded-[8px] px-2.5 py-1.5 text-muted hover:bg-sunken">None of these</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="mb-1 text-[16px] font-bold">Cards to check ({cards.length})</h2>
        <p className="mb-2 text-[13px] text-muted">Several printings share this card number (e.g. Poké Ball Pattern) or the name differs. Pick the printing that is exactly this card.</p>
        {!cards.length && <p className="rounded-tile border border-line bg-surface p-4 text-[14px] text-muted"><LuCheck className="mr-1 inline size-4 text-ok" />Nothing to check.</p>}
        <ul className="space-y-2">
          {cards.map((r) => (
            <li key={r.id} className="grid grid-cols-[56px_1fr] gap-3 rounded-tile border border-line bg-surface p-3 text-[13.5px]">
              <CardImage src={r.card?.image_small} alt="" className="aspect-[63/88] w-14 rounded-[4px]" label={r.card?.name} />
              <div className="min-w-0">
                <p className="font-semibold">{displayCardName(r.card?.name, dex, r.card?.names)} <span className="font-normal text-muted">#{r.card?.number ?? "–"} · {displaySetName(r.card?.set)}{r.image_lang ? ` · picture ${r.image_lang.toUpperCase()}` : ""}</span></p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(Array.isArray(r.candidates) ? r.candidates : []).map((c) => (
                    <button key={c.id} onClick={() => pickCard(r, c)} disabled={busy === `c-${r.id}`} className="rounded-[8px] border border-line px-2.5 py-1.5 text-left hover:border-brand/50 hover:bg-brand/5">
                      {displayCardName(c.name, dex)} <span className="text-muted">· {c.number}</span>
                    </button>
                  ))}
                  <button onClick={() => pickCard(r, null)} className="rounded-[8px] px-2.5 py-1.5 text-muted hover:bg-sunken">None of these</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="mb-1 text-[16px] font-bold">Recently downloaded pictures</h2>
        <p className="mb-2 text-[13px] text-muted">
          The last pictures the automatic run downloaded from a provider, stored in our storage and assigned to a card.
          <b> Report incorrect</b> takes it off that card and makes sure this picture is never assigned to it again (another match can still be found).
          <b> Lock as checked</b> means automatic runs will never change it. No picture from any provider?
          Upload your own in <Link to="/admin?tab=images" className="font-semibold text-link hover:underline"><LuUpload className="inline size-3.5" /> Missing images</Link> – uploaded pictures are never replaced.
        </p>
        {!recent.length && <p className="rounded-tile border border-line bg-surface p-4 text-[14px] text-muted">No pictures yet – they appear after the first run with a key.</p>}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {recent.map((r) => (
            <li key={r.id} className="flex flex-col rounded-tile border border-line bg-surface p-2 text-[12px]">
              <a href={r.high_url ?? r.low_url ?? undefined} target="_blank" rel="noopener noreferrer" title="Open the large picture">
                <CardImage src={r.low_url} alt={r.card?.name ?? ""} className="aspect-[63/88] w-full rounded-[4px]" />
              </a>
              <p className="mt-1.5 truncate font-semibold" title={displayCardName(r.card?.name, dex, r.card?.names)}>{displayCardName(r.card?.name, dex, r.card?.names)}</p>
              <p className="truncate text-muted">#{r.card?.number ?? "–"} · {displaySetName(r.card?.set)}</p>
              <p className="text-muted">{r.image_lang ? `${r.image_lang.toUpperCase()} picture` : "Main picture"} · {r.high_url ? "small + large" : "small only"}</p>
              <p className="text-muted">{r.provider} · {new Date(r.checked_at).toLocaleDateString()}</p>
              <div className="mt-auto flex flex-col items-start gap-0.5 pt-1">
                {r.locked ? (
                  <button onClick={() => lock(r, false)} disabled={busy === `l-${r.id}`} title="Automatic runs may change this picture again" className="inline-flex items-center gap-1 text-muted hover:underline"><LuLockOpen className="size-3.5" />Locked · unlock</button>
                ) : (
                  <button onClick={() => lock(r, true)} disabled={busy === `l-${r.id}`} title="This picture is correct – never change it automatically" className="inline-flex items-center gap-1 font-semibold text-ok hover:underline"><LuLock className="size-3.5" />Lock as checked</button>
                )}
                <button onClick={() => wrong(r)} disabled={busy === `w-${r.id}`} title="Wrong card: remove it from this card and never assign it again" className="inline-flex items-center gap-1 font-semibold text-sale hover:underline"><LuCircleAlert className="size-3.5" />Report incorrect</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <button onClick={() => void load()} className={button({ variant: "outline", size: "sm" })}><LuRefreshCw className="size-4" />Reload</button>
    </div>
  );
}
