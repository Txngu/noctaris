import { useI18n, pick } from "../lib/i18n";
import { INFO_PAGE } from "../lib/routes";
import { useQuery } from "../data/useQuery";
import { PageHero } from "../components/layout/PageHero";
import { StateNotice } from "../components/ui/StateNotice";
import { cn } from "../lib/cn";
import { Placeholder } from "./Placeholder";
import { SupportForm } from "./Support";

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

export function InfoPage({ slug: urlSlug }: { slug: string }) {
  const { t, lang } = useI18n();
  // English address ("/info/terms") → the name the page is saved under ("agb"); new pages use their own name.
  const slug = INFO_PAGE[urlSlug] ?? urlSlug;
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
        {slug === "kontakt" && <aside className="self-start rounded-tile border border-line bg-surface p-6 shadow-tile"><SupportForm /></aside>}
      </div>
    </>
  );
}
