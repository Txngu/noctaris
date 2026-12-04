import { useMemo, useState, type FormEvent } from "react";
import { LuBookOpen, LuPlus, LuLibrary, LuLoaderCircle } from "react-icons/lu";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { supabase } from "../../lib/supabase";
import { Link, navigate } from "../../lib/router";
import { useQuery } from "../../data/useQuery";
import { createBinder, fetchMyBinders, type Binder } from "../../data/binders";
import { fetchSets, localName, TCG_GAMES, type TcgGame } from "../../data/catalog";
import { GAME_STYLE, langLabel } from "../../components/db/games";
import { PageHero } from "../../components/layout/PageHero";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink, button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";

const field = "h-11 w-full rounded-[8px] border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";

function NewBinder({ onDone }: { onDone: (id: string) => void }) {
  const { t, lang } = useI18n();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Binder["kind"]>("custom");
  const [slots, setSlots] = useState(9);
  const [category, setCategory] = useState("");
  const [game, setGame] = useState<TcgGame>("pokemon");
  const [region, setRegion] = useState("eu");
  const [setId, setSetId] = useState<number | "">("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const r = game === "pokemon" ? region : "global";
  const sets = useQuery(`binder-sets-${game}-${r}`, (db) => fetchSets(db, game, r as "eu" | "as" | "global", r === "as" ? "ja" : "en"));
  const setList = sets.status === "ok" ? sets.data.filter((s) => s.cards_available > 0) : [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !name.trim() || (kind === "set" && !setId)) return;
    setBusy(true);
    setErr("");
    try {
      const id = await createBinder(supabase, { name: name.trim(), kind, set_id: kind === "set" ? Number(setId) : null, slots, category: category.trim() || null });
      onDone(id);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-tile border border-line bg-surface p-5 shadow-tile">
      <h2 className="flex items-center gap-2 text-[17px] font-extrabold"><LuPlus className="size-5 text-brand" /> {t("binder.new")}</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-[13px] font-semibold sm:col-span-2">
          {t("binder.name")}
          <input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("binder.namePh")} className={cn(field, "mt-1")} />
        </label>
        <fieldset className="sm:col-span-2">
          <legend className="text-[13px] font-semibold">{t("binder.kind")}</legend>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            {(["custom", "set"] as const).map((k) => (
              <label key={k} className={cn("flex cursor-pointer gap-3 rounded-[10px] border p-3", kind === k ? "border-brand bg-tint/40" : "border-line")}>
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} className="mt-1 size-4 accent-[#6d3bf5]" />
                <span><b className="block text-[14px]">{t(`binder.kind_${k}`)}</b><span className="text-[12.5px] text-muted">{t(`binder.kind_${k}Text`)}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        {kind === "set" && (
          <>
            <label className="block text-[13px] font-semibold">
              {t("binder.game")}
              <select value={game} onChange={(e) => { setGame(e.target.value as TcgGame); setSetId(""); }} className={cn(field, "mt-1")}>
                {TCG_GAMES.map((g) => <option key={g} value={g}>{t(`games.${g}`)}</option>)}
              </select>
            </label>
            {game === "pokemon" ? (
              <label className="block text-[13px] font-semibold">
                {t("db.region")}
                <select value={region} onChange={(e) => { setRegion(e.target.value); setSetId(""); }} className={cn(field, "mt-1")}>
                  <option value="eu">{t("db.regionEuShort")}</option>
                  <option value="as">{t("db.regionAsShort")} · {langLabel("ja", lang)}</option>
                </select>
              </label>
            ) : <span />}
            <label className="block text-[13px] font-semibold sm:col-span-2">
              {t("binder.set")}
              <select required value={setId} onChange={(e) => setSetId(e.target.value ? Number(e.target.value) : "")} className={cn(field, "mt-1")} disabled={sets.status !== "ok"}>
                <option value="">{sets.status === "loading" ? "…" : t("binder.setPick")}</option>
                {setList.map((s) => <option key={s.id} value={s.id}>{localName(s, lang)}{s.code ? ` (${s.code})` : ""} · {s.cards_available}</option>)}
              </select>
            </label>
          </>
        )}
        <label className="block text-[13px] font-semibold">
          {t("binder.slots")}
          <select value={slots} onChange={(e) => setSlots(Number(e.target.value))} className={cn(field, "mt-1")}>
            {[4, 9, 12].map((n) => <option key={n} value={n}>{t("binder.slotsN", { n })}</option>)}
          </select>
        </label>
        <label className="block text-[13px] font-semibold">
          {t("binder.category")}
          <input maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} placeholder={t("binder.categoryPh")} className={cn(field, "mt-1")} />
        </label>
      </div>
      {err && <p className="mt-3 text-[13px] text-sale">{t("db.saveError")}</p>}
      <button disabled={busy} className={cn(button({ size: "md" }), "mt-4")}>
        {busy ? <LuLoaderCircle className="size-4 animate-spin" /> : <LuPlus className="size-4" />} {t("binder.create")}
      </button>
    </form>
  );
}

function BinderCover({ b }: { b: Binder }) {
  const { t, lang } = useI18n();
  const count = b.kind === "set" ? b.set?.cards_available ?? 0 : b.binder_cards?.[0]?.count ?? 0;
  const style = b.set ? GAME_STYLE[b.set.game] : null;
  return (
    <Link
      to={`/binder/${b.id}`}
      className="group relative flex aspect-[4/5] flex-col justify-between overflow-hidden rounded-[14px] border border-black/10 p-5 text-white shadow-tile transition hover:-translate-y-0.5 hover:shadow-pop"
      style={{ background: style?.bg ?? "linear-gradient(150deg,#4b2bb8 0%,#2a1670 55%,#140a3a 100%)" }}
    >
      {/* spine + stitching */}
      <span className="absolute inset-y-0 left-0 w-5 bg-black/25" aria-hidden="true" />
      <span className="absolute inset-3 left-8 rounded-[10px] border border-dashed border-white/25" aria-hidden="true" />
      <span className="relative pl-4">
        {b.category && <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide">{b.category}</span>}
      </span>
      <span className="relative pl-4">
        <span className="block text-[20px] font-extrabold leading-tight drop-shadow">{b.name}</span>
        <span className="mt-1 block text-[12.5px] text-white/80">
          {b.kind === "set" && b.set ? localName(b.set, lang) : t("binder.kind_custom")} · {t("binder.cardsN", { n: count })} · {t("binder.slotsN", { n: b.slots })}
        </span>
      </span>
    </Link>
  );
}

export function Binders() {
  const { t } = useI18n();
  const { user, ready } = useAuth();
  const q = useQuery(`binders-${user?.id ?? "anon"}`, (db) => (user ? fetchMyBinders(db) : Promise.resolve([])), { cache: false });
  const [showNew, setShowNew] = useState(false);
  const binders = q.status === "ok" ? q.data : [];
  const groups = useMemo(() => {
    const m = new Map<string, Binder[]>();
    for (const b of binders) m.set(b.category ?? "", [...(m.get(b.category ?? "") ?? []), b]);
    return [...m].sort((a, b) => (a[0] === "" ? 1 : b[0] === "" ? -1 : a[0].localeCompare(b[0])));
  }, [binders]);

  return (
    <>
      <PageHero compact crumbs={[{ label: t("db.nav"), to: "/karten" }, { label: t("binder.title") }]} titleA="" titleB={t("binder.title")} text={t("binder.intro")} />
      <div className="container-x py-8">
        {!ready ? (
          <div className="h-40 animate-pulse rounded-tile bg-sunken" />
        ) : !user ? (
          <StateNotice kind="empty" title={t("binder.loginTitle")} text={t("binder.loginText")} action={<ButtonLink to="/konto">{t("db.login")}</ButtonLink>} />
        ) : q.status === "error" ? (
          <StateNotice kind="error" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />
        ) : q.status === "offline" ? (
          <StateNotice kind="offline" title={t("state.notConnectedTitle")} text={t("state.notConnectedText")} />
        ) : (
          <div className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-[15px] font-bold"><LuLibrary className="size-5 text-brand" /> {t("binder.countN", { n: binders.length })}</p>
              <div className="flex gap-2">
                <ButtonLink to="/wunschliste" variant="outline" size="sm">{t("nav.wishlist")}</ButtonLink>
                <button onClick={() => setShowNew((s) => !s)} className={button({ size: "sm" })}><LuPlus className="size-4" /> {t("binder.new")}</button>
              </div>
            </div>
            {(showNew || (q.status === "ok" && !binders.length)) && <NewBinder onDone={(id) => navigate(`/binder/${id}`)} />}
            {q.status === "loading" && <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{[0, 1, 2].map((i) => <div key={i} className="aspect-[4/5] animate-pulse rounded-[14px] bg-sunken" />)}</div>}
            {groups.map(([cat, list]) => (
              <section key={cat || "-"}>
                <h2 className="mb-3 flex items-center gap-2 text-[16px] font-extrabold"><LuBookOpen className="size-4 text-faint" /> {cat || t("binder.noCategory")}</h2>
                <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                  {list.map((b) => <li key={b.id}><BinderCover b={b} /></li>)}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
