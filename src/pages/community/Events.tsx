import { useMemo, useState, type FormEvent } from "react";
import { LuCalendarDays, LuChevronLeft, LuChevronRight, LuMapPin, LuClock, LuArrowRight, LuUsers, LuLoaderCircle, LuCircleCheck } from "react-icons/lu";
import { useI18n, pick, type Lang } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { supabase } from "../../lib/supabase";
import { useQuery } from "../../data/useQuery";
import { EVENT_TYPES, fetchEvent, fetchEvents, fetchLocations, fetchUpcoming, signUpForEvent, type EventType, type ShopEvent } from "../../data/community";
import { GAME_ART } from "../../data/art";
import { EVENT_STYLE } from "../../components/events/eventStyle";
import { PageHero } from "../../components/layout/PageHero";
import { Select } from "../../components/ui/Field";
import { StateNotice } from "../../components/ui/StateNotice";
import { CardImage } from "../../components/ui/CardImage";
import { button } from "../../components/ui/Button";
import { LogoMark } from "../../components/layout/Logo";
import { cn } from "../../lib/cn";
import { Placeholder } from "../Placeholder";

const loc = (lang: Lang) => (lang === "en" ? "en-GB" : `${lang}-LU`);
const time = (iso: string, lang: Lang) => new Date(iso).toLocaleTimeString(loc(lang), { hour: "2-digit", minute: "2-digit" });
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

function DateBadge({ iso, lang }: { iso: string; lang: Lang }) {
  const d = new Date(iso);
  return (
    <span className="grid w-12 place-items-center rounded-[10px] bg-surface py-1 text-center shadow-tile">
      <span className="text-[10.5px] font-bold uppercase text-muted">{d.toLocaleDateString(loc(lang), { weekday: "short" }).replace(".", "")}</span>
      <span className="text-[20px] font-extrabold leading-none">{d.getDate()}</span>
      <span className="text-[10.5px] font-bold uppercase text-muted">{d.toLocaleDateString(loc(lang), { month: "short" }).replace(".", "")}</span>
    </span>
  );
}

function Highlight({ ev }: { ev: ShopEvent }) {
  const { t, lang } = useI18n();
  const s = EVENT_STYLE[ev.type];
  const Icon = s.icon;
  return (
    <article className="grid grid-cols-[112px_1fr] gap-3 rounded-tile border border-line bg-surface p-2.5 shadow-tile">
      <div className="relative overflow-hidden rounded-[10px]" style={{ background: s.tile }}>
        {ev.image_url ? <CardImage src={ev.image_url} alt="" fit="cover" className="absolute inset-0 size-full" /> : <LogoMark className="absolute -bottom-6 -right-6 size-24 text-white opacity-25" />}
        <span className="absolute left-2 top-2"><DateBadge iso={ev.starts_at} lang={lang} /></span>
      </div>
      <div className="min-w-0 py-0.5">
        <span className={cn("inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11px] font-bold", s.chip)}><Icon className="size-3" /> {t(`ev.${ev.type}`)}</span>
        <h3 className="mt-1 line-clamp-2 text-[14px] font-bold leading-snug">{pick(ev, "title", lang)}</h3>
        {ev.location && <p className="mt-1 flex items-center gap-1 text-[12px] text-muted"><LuMapPin className="size-3.5 shrink-0" /> <span className="truncate">{ev.location.name}, {ev.location.city}</span></p>}
        <p className="flex items-center gap-1 text-[12px] text-muted"><LuClock className="size-3.5" /> {time(ev.starts_at, lang)}{ev.ends_at ? ` – ${time(ev.ends_at, lang)}` : ""}</p>
        <Link to={`/events/${ev.slug}`} className={cn(button({ size: "sm" }), "mt-2 h-8 w-full text-[12.5px]")}>{t("ev.signup")} <LuArrowRight className="size-3.5" /></Link>
      </div>
    </article>
  );
}

export function Events() {
  const { t, lang } = useI18n();
  const today = new Date();
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [type, setType] = useState<EventType | "all">("all");
  const [location, setLocation] = useState("");

  // Calendar grid: Monday-first, 5–6 weeks.
  const gridStart = new Date(month);
  gridStart.setDate(1 - ((month.getDay() + 6) % 7));
  const weeks = Math.ceil((((month.getDay() + 6) % 7) + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7);
  const gridEnd = new Date(gridStart);
  gridEnd.setDate(gridStart.getDate() + weeks * 7);

  const q = useQuery(`events-${gridStart.toISOString()}`, (db) => fetchEvents(db, gridStart, gridEnd));
  const up = useQuery("events-upcoming", (db) => fetchUpcoming(db, 5));
  const locQ = useQuery("locations", fetchLocations);
  const match = (e: ShopEvent) => (type === "all" || e.type === type) && (!location || e.location_id === location);
  const events = (q.status === "ok" ? q.data : []).filter(match);
  const upcoming = (up.status === "ok" ? up.data : []).filter(match);

  const days = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => { const d = new Date(gridStart); d.setDate(gridStart.getDate() + i); return d; }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gridStart.getTime(), weeks]);
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(loc(lang), { weekday: "short" }).replace(".", ""));
  const go = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  const typeButtons: (EventType | "all")[] = ["all", "release", "prerelease", "tournament", "tradenight", "convention", "livestream"];

  return (
    <>
      <PageHero crumbs={[{ label: t("nav.calendar") }]} kicker={t("ev.kicker")} titleA={t("ev.titleA")} titleB={t("ev.titleB")} text={t("ev.text")} art={GAME_ART.events} />

      <div className="container-x mt-6 flex flex-wrap items-center gap-2">
        <div className="no-scrollbar flex flex-1 gap-2 overflow-x-auto">
          {typeButtons.map((ty) => {
            const Icon = ty === "all" ? LuCalendarDays : EVENT_STYLE[ty].icon;
            return (
              <button key={ty} onClick={() => setType(ty)} aria-pressed={type === ty} className={cn("flex h-11 shrink-0 items-center gap-2 rounded-[10px] border px-4 text-[13.5px] font-semibold shadow-tile transition", type === ty ? "border-brand bg-brand text-white" : "border-line bg-surface hover:border-brand/40")}>
                <Icon className="size-4" /> {ty === "all" ? t("ev.all") : t(`ev.${ty}`)}
              </button>
            );
          })}
        </div>
        {locQ.status === "ok" && locQ.data.length > 0 && (
          <Select label={t("ev.allLocations")} value={location} onChange={setLocation} className="w-full sm:w-56">
            <option value="">{t("ev.allLocations")}</option>
            {locQ.data.map((l) => <option key={l.id} value={l.id}>{l.name}, {l.city}</option>)}
          </Select>
        )}
      </div>

      <div className="container-x mt-5 grid gap-6 lg:grid-cols-[1fr_330px]">
        <section className="rounded-tile border border-line bg-surface p-4 shadow-tile md:p-5" aria-label={t("ev.titleB")}>
          <div className="flex items-center gap-3">
            <button onClick={() => go(-1)} aria-label={t("ev.prevMonth")} className="grid size-10 place-items-center rounded-[10px] border border-line hover:border-brand/40"><LuChevronLeft className="size-5" /></button>
            <button onClick={() => go(1)} aria-label={t("ev.nextMonth")} className="grid size-10 place-items-center rounded-[10px] border border-line hover:border-brand/40"><LuChevronRight className="size-5" /></button>
            <h2 className="ml-2 text-[24px] font-extrabold capitalize tracking-tight">{month.toLocaleDateString(loc(lang), { month: "long", year: "numeric" })}</h2>
            <button onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))} className={cn(button({ variant: "outline", size: "sm" }), "ml-auto")}>{t("ev.today")}</button>
          </div>

          {q.status === "offline" && <StateNotice kind="offline" className="mt-4" title={t("state.notConnectedTitle")} />}
          {q.status === "error" && <StateNotice kind="error" className="mt-4" title={t("state.error")} action={<button onClick={q.retry} className={button({ variant: "outline" })}>{t("state.retry")}</button>} />}

          {/* Desktop month grid */}
          <div className="mt-4 hidden overflow-hidden rounded-[12px] border border-line md:block">
            <div className="grid grid-cols-7 bg-sunken text-center text-[12.5px] font-semibold text-muted">
              {weekdays.map((w) => <div key={w} className="py-2.5 capitalize">{w}</div>)}
            </div>
            <div className="grid grid-cols-7">
              {days.map((d) => {
                const inMonth = d.getMonth() === month.getMonth();
                const list = events.filter((e) => sameDay(new Date(e.starts_at), d));
                return (
                  <div key={d.toISOString()} className={cn("min-h-[104px] border-r border-t border-line p-1.5 [&:nth-child(7n)]:border-r-0", !inMonth && "bg-sunken/40")}>
                    <span className={cn("inline-grid size-6 place-items-center rounded-full text-[12.5px] font-semibold", sameDay(d, today) ? "bg-brand text-white" : inMonth ? "text-ink" : "text-faint")}>{d.getDate()}</span>
                    <ul className="mt-1 space-y-1">
                      {list.map((e) => {
                        const s = EVENT_STYLE[e.type];
                        const Icon = s.icon;
                        return (
                          <li key={e.id}>
                            <Link to={`/events/${e.slug}`} className={cn("block rounded-[6px] px-1.5 py-1 text-[11px] font-semibold leading-tight transition hover:brightness-95", s.chip)}>
                              <span className="flex items-center gap-1"><Icon className="size-3 shrink-0" /> {time(e.starts_at, lang)}</span>
                              <span className="line-clamp-2">{pick(e, "title", lang)}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile: agenda list */}
          <ol className="mt-4 space-y-2 md:hidden">
            {events.filter((e) => new Date(e.starts_at).getMonth() === month.getMonth()).map((e) => {
              const s = EVENT_STYLE[e.type];
              return (
                <li key={e.id}>
                  <Link to={`/events/${e.slug}`} className="flex items-center gap-3 rounded-[12px] border border-line p-2.5">
                    <DateBadge iso={e.starts_at} lang={lang} />
                    <span className="min-w-0">
                      <span className={cn("rounded-[6px] px-1.5 py-0.5 text-[11px] font-bold", s.chip)}>{t(`ev.${e.type}`)}</span>
                      <span className="mt-0.5 block truncate text-[14px] font-bold">{pick(e, "title", lang)}</span>
                      <span className="text-[12px] text-muted">{time(e.starts_at, lang)}{e.location ? ` · ${e.location.city}` : ""}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
            {q.status === "ok" && !events.some((e) => new Date(e.starts_at).getMonth() === month.getMonth()) && <li className="py-6 text-center text-[14px] text-muted">{t("ev.dayEmpty")}</li>}
          </ol>
        </section>

        <aside>
          <h2 className="text-[20px] font-extrabold tracking-tight">{t("ev.highlights")}</h2>
          <div className="mt-3 space-y-3">
            {up.status === "loading" && Array.from({ length: 3 }, (_, i) => <div key={i} className="h-32 animate-pulse rounded-tile bg-sunken" />)}
            {up.status === "ok" && upcoming.length === 0 && <p className="rounded-tile border border-dashed border-line bg-surface p-6 text-center text-[14px] text-muted">{t("ev.noUpcoming")}</p>}
            {upcoming.map((e) => <Highlight key={e.id} ev={e} />)}
          </div>
        </aside>
      </div>

      <section className="container-x mt-10">
        <h2 className="text-[24px] font-extrabold tracking-tight">{t("ev.categories")}</h2>
        <p className="text-[14px] text-muted">{t("ev.categoriesSub")}</p>
        <ul className="no-scrollbar mt-4 flex gap-3 overflow-x-auto pb-1 lg:grid lg:grid-cols-5">
          {([["prerelease", "catRelease"], ["tournament", "catTournament"], ["tradenight", "catTrade"], ["convention", "catConvention"], ["livestream", "catLivestream"]] as const).map(([ty, text]) => {
            const s = EVENT_STYLE[ty];
            const Icon = s.icon;
            return (
              <li key={ty} className="w-[240px] shrink-0 lg:w-auto">
                <button onClick={() => { setType(ty); window.scrollTo({ top: 300, behavior: "smooth" }); }} className="group relative isolate flex h-[150px] w-full flex-col justify-end overflow-hidden rounded-tile p-4 text-left text-night-ink shadow-tile">
                  <span className="absolute inset-0 -z-10" style={{ background: s.tile }} />
                  <LogoMark className="absolute -right-9 -top-9 -z-10 size-28 text-night-ink opacity-10 transition-transform duration-700 group-hover:rotate-45 motion-reduce:transition-none" />
                  <span className="absolute left-4 top-4 grid size-10 place-items-center rounded-full bg-white text-night"><Icon className="size-5" /></span>
                  <span className="text-[16px] font-bold">{t(`ev.${ty}`)}</span>
                  <span className="pr-10 text-[12.5px] leading-snug text-night-ink/85">{t(`ev.${text}`)}</span>
                  <span className="absolute bottom-4 right-4 grid size-8 place-items-center rounded-full bg-white text-night"><LuArrowRight className="size-4" /></span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

export function EventPage({ slug }: { slug: string }) {
  const { t, lang } = useI18n();
  const q = useQuery(`event-${slug}`, (db) => fetchEvent(db, slug), { cache: false });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "ok" | "already" | "full" | "error" | "invalid">("idle");

  if (q.status === "loading") return <div className="container-x py-10"><div className="h-64 animate-pulse rounded-tile bg-sunken" /></div>;
  if (q.status === "offline") return <div className="container-x py-10"><StateNotice kind="offline" title={t("state.notConnectedTitle")} /></div>;
  if (q.status === "error") return <div className="container-x py-10"><StateNotice kind="error" title={t("state.error")} /></div>;
  if (!q.data) return <Placeholder notFound />;
  const { event: ev, taken } = q.data;
  const s = EVENT_STYLE[ev.type];
  const Icon = s.icon;
  const past = new Date(ev.ends_at ?? ev.starts_at) < new Date();
  const left = ev.capacity != null ? Math.max(0, ev.capacity - taken) : null;
  const d = new Date(ev.starts_at);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setState("invalid");
    if (!supabase) return setState("error");
    setState("busy");
    setState(await signUpForEvent(supabase, ev.id, name, email));
  };
  const input = "h-12 w-full rounded-[8px] border border-line bg-surface px-3.5 text-[15px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";

  return (
    <div className="container-x py-8">
      <Link to="/events" className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-link hover:underline"><LuChevronLeft className="size-4" /> {t("ev.back")}</Link>
      <div className="mt-4 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <article className="overflow-hidden rounded-tile border border-line bg-surface shadow-tile">
          <div className="relative h-56 md:h-72" style={{ background: s.tile }}>
            {ev.image_url ? <CardImage src={ev.image_url} alt="" fit="cover" className="absolute inset-0 size-full" /> : <LogoMark className="absolute -bottom-16 -right-10 size-80 text-white opacity-20" />}
          </div>
          <div className="p-6">
            <span className={cn("inline-flex items-center gap-1.5 rounded-[6px] px-2 py-1 text-[12px] font-bold", s.chip)}><Icon className="size-3.5" /> {t(`ev.${ev.type}`)}</span>
            <h1 className="mt-2 text-[30px] font-extrabold leading-tight tracking-tight">{pick(ev, "title", lang)}</h1>
            <dl className="mt-4 grid gap-3 text-[14px] sm:grid-cols-2">
              <div className="flex gap-2"><LuCalendarDays className="mt-0.5 size-5 text-link" /><div><dt className="text-muted">{t("ev.when")}</dt><dd className="font-semibold">{d.toLocaleDateString(loc(lang), { weekday: "long", day: "numeric", month: "long", year: "numeric" })}, {time(ev.starts_at, lang)}{ev.ends_at ? ` – ${time(ev.ends_at, lang)}` : ""}</dd></div></div>
              {ev.location && <div className="flex gap-2"><LuMapPin className="mt-0.5 size-5 text-link" /><div><dt className="text-muted">{t("ev.where")}</dt><dd className="font-semibold">{ev.location.name}<br /><span className="font-normal text-muted">{[ev.location.address, ev.location.city].filter(Boolean).join(", ")}</span></dd></div></div>}
            </dl>
            {pick(ev, "description", lang) && <p className="mt-5 whitespace-pre-line text-[15px] leading-relaxed text-ink/90">{pick(ev, "description", lang)}</p>}
          </div>
        </article>

        <aside className="self-start rounded-tile border border-line bg-surface p-6 shadow-tile">
          <h2 className="text-[20px] font-extrabold">{t("ev.signup")}</h2>
          {left != null && <p className={cn("mt-1 flex items-center gap-1.5 text-[14px] font-semibold", left === 0 ? "text-sale" : "text-ok")}><LuUsers className="size-4" /> {left === 0 ? t("ev.full") : t("ev.spots", { n: left, cap: ev.capacity! })}</p>}
          {past ? (
            <p className="mt-4 text-muted">{t("ev.past")}</p>
          ) : state === "ok" ? (
            <p className="mt-4 flex items-start gap-2 rounded-[10px] bg-ok/10 p-3 text-[14px] text-ok"><LuCircleCheck className="mt-0.5 size-5 shrink-0" /> {t("ev.signedUp")}</p>
          ) : left === 0 ? null : (
            <form onSubmit={submit} noValidate className="mt-4 space-y-3">
              <label className="block"><span className="mb-1 block text-[13px] font-semibold">{t("ev.name")}</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className={input} /></label>
              <label className="block"><span className="mb-1 block text-[13px] font-semibold">{t("ev.email")}</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className={input} /></label>
              {state === "invalid" && <p className="text-[13px] text-sale">{t("footer.invalidEmail")}</p>}
              {state === "already" && <p className="text-[13px] text-sale">{t("ev.already")}</p>}
              {state === "full" && <p className="text-[13px] text-sale">{t("ev.isFull")}</p>}
              {state === "error" && <p className="text-[13px] text-sale">{t("state.error")}</p>}
              <button disabled={state === "busy"} className={cn(button({ size: "lg" }), "w-full")}>
                {state === "busy" && <LuLoaderCircle className="size-5 animate-spin" />} {t("ev.send")}
              </button>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}

export { EVENT_TYPES };
