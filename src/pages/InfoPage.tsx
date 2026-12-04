import { useState, type FormEvent } from "react";
import { LuLoaderCircle, LuCircleCheck } from "react-icons/lu";
import { useI18n, pick } from "../lib/i18n";
import { supabase } from "../lib/supabase";
import { useQuery } from "../data/useQuery";
import { PageHero } from "../components/layout/PageHero";
import { StateNotice } from "../components/ui/StateNotice";
import { button } from "../components/ui/Button";
import { cn } from "../lib/cn";
import { Placeholder } from "./Placeholder";

type Page = { slug: string; title_de: string; title_fr: string | null; title_en: string | null; body_de: string; body_fr: string | null; body_en: string | null; updated_at: string };

/** Very small text format: "## " heading, "- " list item, blank line = new paragraph. */
function Body({ text }: { text: string }) {
  const blocks = text.trim().split(/\n\s*\n/);
  return (
    <div className="space-y-4 text-[15px] leading-relaxed text-ink/90">
      {blocks.map((b, i) => {
        if (b.startsWith("## ")) return <h2 key={i} className="pt-2 text-[20px] font-bold text-ink">{b.slice(3)}</h2>;
        const lines = b.split("\n");
        if (lines.every((l) => l.startsWith("- "))) return <ul key={i} className="list-disc space-y-1 pl-5">{lines.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>;
        return <p key={i} className="whitespace-pre-line">{b}</p>;
      })}
    </div>
  );
}

function ContactForm() {
  const { t } = useI18n();
  const [f, setF] = useState({ name: "", email: "", message: "" });
  const [state, setState] = useState<"idle" | "busy" | "ok" | "error" | "invalid">("idle");
  const input = "w-full rounded-[8px] border border-line bg-surface px-3.5 text-[15px] outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/10";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (f.name.trim().length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()) || f.message.trim().length < 5) return setState("invalid");
    if (!supabase) return setState("error");
    setState("busy");
    const { error } = await supabase.from("contact_messages").insert({ name: f.name.trim(), email: f.email.trim(), message: f.message.trim() });
    setState(error ? "error" : "ok");
  };
  if (state === "ok") return <p className="flex items-start gap-2 rounded-[10px] bg-ok/10 p-4 text-ok"><LuCircleCheck className="mt-0.5 size-5" /> {t("info.contactOk")}</p>;
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <h2 className="text-[20px] font-bold">{t("info.contactTitle")}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label><span className="mb-1 block text-[13px] font-semibold">{t("info.contactName")}</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" className={cn(input, "h-11")} /></label>
        <label><span className="mb-1 block text-[13px] font-semibold">{t("info.contactEmail")}</span><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" className={cn(input, "h-11")} /></label>
      </div>
      <label className="block"><span className="mb-1 block text-[13px] font-semibold">{t("info.contactMsg")}</span><textarea rows={6} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} className={cn(input, "py-2.5")} /></label>
      {state === "invalid" && <p className="text-[13px] text-sale">{t("cart.required")}</p>}
      {state === "error" && <p className="text-[13px] text-sale">{t("state.error")}</p>}
      <button disabled={state === "busy"} className={button()}>{state === "busy" && <LuLoaderCircle className="size-4 animate-spin" />} {t("info.contactSend")}</button>
    </form>
  );
}

export function InfoPage({ slug }: { slug: string }) {
  const { t, lang } = useI18n();
  const q = useQuery(`page-${slug}`, async (db) => {
    const { data, error } = await db.from("site_pages").select("*").eq("slug", slug).maybeSingle();
    if (error) throw error;
    return data as Page | null;
  });
  if (q.status === "ok" && !q.data) return <Placeholder notFound />;
  const page = q.status === "ok" ? q.data : null;
  const body = page ? pick(page, "body", lang) : "";
  return (
    <>
      <PageHero compact crumbs={[{ label: page ? pick(page, "title", lang) : "…" }]} titleA="" titleB={page ? pick(page, "title", lang) : " "} />
      <div className={cn("container-x grid gap-8 py-8", slug === "kontakt" ? "lg:grid-cols-[1fr_380px]" : "max-w-4xl")}>
        <article className="rounded-tile border border-line bg-surface p-6 shadow-tile md:p-8">
          {q.status === "loading" && <div className="h-40 animate-pulse rounded bg-sunken" />}
          {q.status === "offline" && <StateNotice kind="offline" title={t("state.notConnectedTitle")} />}
          {q.status === "error" && <StateNotice kind="error" title={t("state.error")} />}
          {page && (body.trim() ? <Body text={body} /> : <p className="text-muted">{t("info.emptyText")}</p>)}
        </article>
        {slug === "kontakt" && <aside className="self-start rounded-tile border border-line bg-surface p-6 shadow-tile"><ContactForm /></aside>}
      </div>
    </>
  );
}
