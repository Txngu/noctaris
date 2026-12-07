import { useEffect, useMemo, useState, type FormEvent } from "react";
import { LuLifeBuoy, LuLoaderCircle, LuCircleCheck, LuInfo, LuTicket } from "react-icons/lu";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { Link } from "../lib/router";
import { PageHero } from "../components/layout/PageHero";
import { button } from "../components/ui/Button";
import { cn } from "../lib/cn";

const TOPICS = ["order", "payment", "shipping", "product", "account", "other"] as const;
const input = "w-full rounded-[8px] border border-line bg-surface px-3.5 text-[15px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(16)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`);

/**
 * General support request → support ticket (stored in the database, visible in Admin → Support tickets).
 * A repeated submit of the same form returns the same ticket. No confirmation e-mail is sent while no
 * e-mail service is set up – the page says so honestly and shows the ticket number instead.
 */
export function SupportForm({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [key, setKey] = useState(newKey);
  const [f, setF] = useState({ name: "", email: "", topic: "order", order: "", message: "" });
  const [state, setState] = useState<"idle" | "busy" | "invalid" | "error" | "limit">("idle");
  const [ticket, setTicket] = useState<string | null>(null);
  useEffect(() => {
    if (user?.email) setF((x) => ({ ...x, email: x.email || user.email! }));
  }, [user]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state === "busy") return;
    if (f.name.trim().length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()) || f.message.trim().length < 5) return setState("invalid");
    if (!supabase) return setState("error");
    setState("busy");
    const { data, error } = await supabase.rpc("create_support_ticket", {
      p_key: key, p_name: f.name, p_email: f.email, p_topic: f.topic, p_order: f.order, p_message: f.message,
    });
    if (error) return setState(error.message.includes("too many") ? "limit" : "error");
    const row = (data as { number: string }[] | null)?.[0];
    if (!row?.number) return setState("error");
    setTicket(row.number);
    setState("idle");
  };

  if (ticket) {
    return (
      <div className="rounded-tile border border-ok/30 bg-ok/8 p-5">
        <p className="flex items-center gap-2 text-[17px] font-bold text-ok"><LuCircleCheck className="size-5" /> {t("support.doneTitle")}</p>
        <p className="mt-2 text-[15px]">{t("support.doneText")}</p>
        <p className="mt-3 inline-flex items-center gap-2 rounded-[10px] bg-surface px-4 py-2.5 text-[20px] font-extrabold tracking-wide shadow-tile"><LuTicket className="size-5 text-brand" /> {ticket}</p>
        <p className="mt-3 flex items-start gap-2 text-[13.5px] text-muted"><LuInfo className="mt-0.5 size-4 shrink-0" /> {t("support.noMail")}</p>
        <button onClick={() => { setTicket(null); setKey(newKey()); setF((x) => ({ ...x, order: "", message: "" })); }} className={cn(button({ variant: "outline", size: "sm" }), "mt-4")}>{t("support.another")}</button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      {!compact && <h2 className="text-[20px] font-bold">{t("support.formTitle")}</h2>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className="mb-1 block text-[13px] font-semibold">{t("info.contactName")}</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" maxLength={80} className={cn(input, "h-11")} /></label>
        <label><span className="mb-1 block text-[13px] font-semibold">{t("info.contactEmail")}</span><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" className={cn(input, "h-11")} /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="mb-1 block text-[13px] font-semibold">{t("support.topic")}</span>
          <select value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} className={cn(input, "h-11")}>
            {TOPICS.map((x) => <option key={x} value={x}>{t(`support.topic_${x}`)}</option>)}
          </select>
        </label>
        <label><span className="mb-1 block text-[13px] font-semibold">{t("support.orderRef")} <span className="font-normal text-faint">({t("support.optional")})</span></span><input value={f.order} onChange={(e) => setF({ ...f, order: e.target.value })} maxLength={40} className={cn(input, "h-11")} /></label>
      </div>
      <label className="block"><span className="mb-1 block text-[13px] font-semibold">{t("info.contactMsg")}</span><textarea rows={6} maxLength={4000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} className={cn(input, "py-2.5")} /></label>
      {state === "invalid" && <p className="text-[13px] text-sale">{t("cart.required")}</p>}
      {state === "error" && <p className="text-[13px] text-sale">{t("support.error")}</p>}
      {state === "limit" && <p className="text-[13px] text-sale">{t("support.limit")}</p>}
      <button disabled={state === "busy"} className={button()}>{state === "busy" && <LuLoaderCircle className="size-4 animate-spin" />} {t("support.send")}</button>
    </form>
  );
}

/** Signed-in customers: their own tickets with status. */
function MyTickets() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [rows, setRows] = useState<{ number: string; topic: string; status: string; created_at: string }[] | null>(null);
  useEffect(() => {
    if (!user || !supabase) return;
    supabase.from("support_tickets").select("number,topic,status,created_at").order("created_at", { ascending: false }).limit(20).then(({ data }) => setRows((data as typeof rows) ?? []));
  }, [user]);
  const fmt = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: "medium" }), [lang]);
  if (!user || !rows?.length) return null;
  return (
    <section className="rounded-tile border border-line bg-surface p-5 shadow-tile">
      <h2 className="text-[16px] font-bold">{t("support.myTickets")}</h2>
      <ul className="mt-3 divide-y divide-line text-[14px]">
        {rows.map((r) => (
          <li key={r.number} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="font-bold">{r.number}</span>
            <span className="text-muted">{t(`support.topic_${r.topic}`)} · {fmt.format(new Date(r.created_at))}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-bold", r.status === "open" ? "bg-[#f59e0b]/15 text-[#b45309]" : r.status === "answered" ? "bg-ok/15 text-ok" : "bg-sunken text-muted")}>{t(`support.status_${r.status}`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Support() {
  const { t } = useI18n();
  return (
    <>
      <PageHero compact crumbs={[{ label: t("support.title") }]} titleA="" titleB={t("support.title")} text={t("support.intro")} />
      <div className="container-x grid gap-8 py-8 lg:grid-cols-[1fr_340px]">
        <div className="rounded-tile border border-line bg-surface p-5 shadow-tile md:p-6"><SupportForm /></div>
        <aside className="space-y-4 self-start">
          <div className="rounded-tile border border-line bg-surface p-5 shadow-tile">
            <p className="flex items-center gap-2 text-[16px] font-bold"><LuLifeBuoy className="size-5 text-brand" /> {t("support.howTitle")}</p>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[14px] text-muted">
              <li>{t("support.how1")}</li>
              <li>{t("support.how2")}</li>
              <li>{t("support.how3")}</li>
            </ol>
            <p className="mt-3 text-[13.5px]"><Link to="/info/faq" className="font-semibold text-brand hover:underline">{t("nav.faq")}</Link></p>
          </div>
          <MyTickets />
        </aside>
      </div>
    </>
  );
}
