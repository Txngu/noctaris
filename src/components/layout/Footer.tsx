import { GAMES } from "../../data/types";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { LuArrowRight, LuInstagram, LuYoutube, LuHeart, LuLoaderCircle } from "react-icons/lu";
import { SiDiscord, SiTiktok } from "react-icons/si";
import { useI18n } from "../../lib/i18n";
import { Link } from "../../lib/router";
import { supabase } from "../../lib/supabase";
import { SITE } from "../../config";
import { Logo } from "./Logo";
import { cn } from "../../lib/cn";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function Newsletter() {
  const { t, lang } = useI18n();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "ok" | "invalid" | "error">("idle");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) return setState("invalid");
    if (!supabase) return setState("error");
    setState("busy");
    const { error } = await supabase.from("newsletter").insert({ email: email.trim().toLowerCase(), lang });
    // 23505 = already subscribed → treat as success
    if (error && error.code !== "23505") return setState("error");
    setState("ok");
    setEmail("");
  };

  return (
    <div>
      <h3 className="flex items-center gap-2 text-[15px] font-bold">{t("footer.newsletter")}</h3>
      <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{t("footer.newsletterText")}</p>
      <form onSubmit={submit} noValidate className="mt-4 flex gap-2">
        <label className="sr-only" htmlFor="nl-email">{t("footer.emailPlaceholder")}</label>
        <input
          id="nl-email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (state !== "idle" && state !== "busy") setState("idle");
          }}
          placeholder={t("footer.emailPlaceholder")}
          aria-invalid={state === "invalid"}
          className={cn(
            "h-11 min-w-0 flex-1 rounded-[8px] border bg-surface px-3.5 text-[14px] outline-none transition placeholder:text-faint focus:border-brand/60 focus:ring-4 focus:ring-brand/10",
            state === "invalid" ? "border-sale" : "border-line",
          )}
        />
        <button
          type="submit"
          disabled={state === "busy"}
          aria-label={t("footer.subscribe")}
          className="grid size-11 shrink-0 place-items-center rounded-[8px] bg-brand text-white transition hover:bg-brand-hover active:bg-brand-press disabled:opacity-70"
        >
          {state === "busy" ? <LuLoaderCircle className="size-5 animate-spin" /> : <LuArrowRight className="size-5" />}
        </button>
      </form>
      <p aria-live="polite" className={cn("mt-2 min-h-5 text-[12.5px]", state === "ok" ? "text-ok" : "text-sale")}>
        {state === "ok" && t("footer.subscribed")}
        {state === "invalid" && t("footer.invalidEmail")}
        {state === "error" && t("state.error")}
      </p>
    </div>
  );
}

function Col({ title, links }: { title: string; links: [string, string][] }) {
  const { t } = useI18n();
  return (
    <div>
      <h3 className="text-[15px] font-bold">{title}</h3>
      <ul className="mt-3 space-y-2">
        {links.map(([label, to]) => (
          <li key={to}>
            <Link to={to} className="text-[13.5px] text-muted transition-colors hover:text-link">
              {t(label)}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const SOCIAL: [keyof typeof SITE.social, ReactNode, string][] = [
  ["instagram", <LuInstagram className="size-5" />, "Instagram"],
  ["youtube", <LuYoutube className="size-5" />, "YouTube"],
  ["discord", <SiDiscord className="size-5" />, "Discord"],
  ["tiktok", <SiTiktok className="size-[18px]" />, "TikTok"],
];

export function Footer() {
  const { t } = useI18n();
  const socials = SOCIAL.filter(([k]) => SITE.social[k]);
  return (
    <footer className="on-night mt-16">
      <div className="container-x grid grid-cols-2 gap-x-6 gap-y-10 py-12 md:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1.6fr] lg:gap-8">
        <div className="col-span-2 max-w-sm md:col-span-3 lg:col-span-1">
          <Logo />
          <p className="mt-5 text-[13.5px] leading-relaxed text-muted">{t("footer.about")}</p>
        </div>
        <Col
          title={t("footer.shop")}
          links={[
            ...GAMES.map((g) => [`games.${g}`, `/spiel/${g}`] as [string, string]),
            ["nav.sealedAll", "/sealed"],
            ["nav.singles", "/einzelkarten"],
            ["nav.accessories", "/zubehoer"],
            ["nav.new", "/neuheiten"],
            ["nav.deals", "/angebote"],
          ]}
        />
        <Col
          title={t("footer.service")}
          links={[
            ["footer.shippingInfo", "/info/versand"],
            ["footer.trackOrder", "/bestellung/verfolgen"],
            ["footer.payment", "/info/zahlung"],
            ["footer.returns", "/info/widerruf"],
            ["footer.faq", "/info/faq"],
            ["footer.contact", "/info/kontakt"],
            ["nav.events", "/events"],
          ]}
        />
        <Col
          title={t("footer.legal")}
          links={[
            ["footer.terms", "/info/agb"],
            ["footer.returns", "/info/widerruf"],
            ["footer.privacy", "/info/datenschutz"],
            ["footer.imprint", "/info/impressum"],
            ["footer.cookies", "/info/cookies"],
          ]}
        />
        <div className="col-span-2 md:col-span-3 lg:col-span-1">
          <Newsletter />
          {socials.length > 0 && (
            <div className="mt-3">
              <h3 className="sr-only">{t("footer.follow")}</h3>
              <ul className="flex gap-1">
                {socials.map(([k, icon, label]) => (
                  <li key={k}>
                    <a
                      href={SITE.social[k]}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={label}
                      className="grid size-10 place-items-center rounded-lg text-ink transition hover:bg-sunken hover:text-link"
                    >
                      {icon}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
      <div className="border-t border-line">
        <div className="container-x flex flex-col gap-2 py-5 text-[12.5px] text-faint sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} Noctaris. {t("footer.rights")}{" "}
            <span className="whitespace-nowrap">
              {t("footer.cardData")}{" "}
              <a href="https://cardcorpus.com" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-ink hover:underline">CardCorpus</a>{" "}
              (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-ink hover:underline">CC BY 4.0</a>)
            </span>
            <ImageCredits />
          </p>
          <p className="flex items-center gap-1.5">
            {t("footer.madeWith")} <LuHeart className="size-3.5 fill-sale text-sale" aria-hidden="true" /> {t("footer.tagline")}
          </p>
        </div>
      </div>
    </footer>
  );
}

/** Credit lines that active picture providers require (e.g. "Data by PokéWallet"), loaded once. */
let creditsCache: Promise<{ id: string; name: string; attribution: string }[]> | null = null;
const PROVIDER_LINKS: Record<string, string> = { pokewallet: "https://pokewallet.io" };
function ImageCredits() {
  const [list, setList] = useState<{ id: string; name: string; attribution: string }[]>([]);
  useEffect(() => {
    if (!supabase) return;
    creditsCache ??= Promise.resolve(supabase.rpc("image_credits")).then(({ data }) => (data as { id: string; name: string; attribution: string }[]) ?? []).catch(() => []);
    let alive = true;
    creditsCache.then((l) => alive && setList(l));
    return () => { alive = false; };
  }, []);
  return (
    <>
      {/* required by the data licences (CardCorpus CC BY 4.0, TCGdex MIT) – always shown */}
      <span className="inline-block">{" · "}Card data from <a href="https://www.cardcorpus.com" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-ink hover:underline">CardCorpus</a> (CC BY 4.0) and <a href="https://tcgdex.dev" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-ink hover:underline">TCGdex</a> (MIT)</span>
      {list.map((c) => (
        <span key={c.id} className="inline-block">
          {" · "}
          {PROVIDER_LINKS[c.id] ? (
            <a href={PROVIDER_LINKS[c.id]} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-ink hover:underline">{c.attribution}</a>
          ) : c.attribution}
        </span>
      ))}
    </>
  );
}
