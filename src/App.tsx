import { prefetch } from "./data/useQuery";
import { fetchSinglesMain } from "./data/shop";
import { useLocation, matchPath } from "./lib/router";
import { TopBar } from "./components/layout/TopBar";
import { Header } from "./components/layout/Header";
import { MainNav } from "./components/layout/MainNav";
import { useEffect as useEffectSticky, useState as useStateSticky } from "react";

/**
 * Header + main menu stay at the top while scrolling. Height and logo never change (a changing height made the
 * page jump back and forth around the switch point); only a soft shadow appears once the page is scrolled.
 */
function StickyTop() {
  const [scrolled, setScrolled] = useStateSticky(false);
  useEffectSticky(() => {
    const f = () => setScrolled(window.scrollY > 8);
    f();
    window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, []);
  return (
    <div className={`sticky top-0 z-40 bg-surface transition-shadow duration-200 ${scrolled ? "shadow-[0_6px_18px_-12px_rgba(20,10,60,0.35)]" : ""}`}>
      <Header />
      <MainNav />
    </div>
  );
}
import { Footer } from "./components/layout/Footer";
import { Home } from "./pages/Home";
import { Placeholder } from "./pages/Placeholder";
import { useI18n } from "./lib/i18n";
import { Listing } from "./pages/shop/Listing";
import { listingFor } from "./pages/shop/listings";
import { ProductPage } from "./pages/shop/ProductPage";
import { Cart, OrderResult } from "./pages/shop/Cart";
import { Singles } from "./pages/shop/Singles";
import { SearchPage } from "./pages/shop/Search";
import { usePokedex } from "./data/pokedex";
import { lazy, Suspense, useState } from "react";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { OfflineBar } from "./components/ui/OfflineBar";
import { LaunchPage } from "./pages/Launch";
import { isClosed, useLaunch } from "./data/launch";
import { useIsAdminState } from "./lib/useIsAdmin";
// Pages most visitors never open (admin, binders, card database, account …) load only when needed,
// so the shop's first page downloads far less JavaScript.
// After a new version is uploaded, an open tab may ask for page files that no longer exist (404).
// Then: try once more, and if it still fails load the new version of the site once (no endless reloading).
const lz = <K extends string>(load: () => Promise<Record<K, any>>, k: K) => // eslint-disable-line @typescript-eslint/no-explicit-any
  lazy(() => load().catch(() => new Promise((ok) => setTimeout(ok, 400)).then(load)).catch((e) => { reloadForNewVersion(); throw e; }).then((m) => ({ default: m[k] })));
export function reloadForNewVersion() {
  try {
    const last = Number(sessionStorage.getItem("nx-reloaded") ?? 0);
    if (Date.now() - last < 60_000) return; // reloaded a minute ago – don't loop
    sessionStorage.setItem("nx-reloaded", String(Date.now()));
  } catch { /* private mode */ }
  // GitHub Pages may keep the old start page for ~10 minutes – a fresh address skips that copy
  location.replace(`${location.pathname}?v=${Date.now()}${location.hash}`);
}
const Support = lz(() => import("./pages/Support"), "Support");
const Account = lz(() => import("./pages/Account"), "Account");
const DbHome = lz(() => import("./pages/db/DbHome"), "DbHome");
const SetBrowser = lz(() => import("./pages/db/SetBrowser"), "SetBrowser");
const SetPage = lz(() => import("./pages/db/SetPage"), "SetPage");
const CardPage = lz(() => import("./pages/db/CardPage"), "CardPage");
const Collection = lz(() => import("./pages/db/Collection"), "Collection");
const Wishlist = lz(() => import("./pages/shop/Wishlist"), "Wishlist");
const Conventions = lz(() => import("./pages/community/Conventions"), "Conventions");
const InfoPage = lz(() => import("./pages/InfoPage"), "InfoPage");
const Admin = lz(() => import("./pages/admin/Admin"), "Admin");
const TrackPage = lz(() => import("./pages/shop/Track"), "TrackPage");
const Binders = lz(() => import("./pages/binder/Binders"), "Binders");
const ConditionGuide = lz(() => import("./pages/ConditionGuide"), "ConditionGuide");
const Unsubscribe = lz(() => import("./pages/Unsubscribe"), "Unsubscribe");
const BinderView = lz(() => import("./pages/binder/BinderView"), "BinderView");
const BinderPrint = lz(() => import("./pages/binder/BinderPrint"), "BinderPrint");
const SharedBinder = lz(() => import("./pages/binder/SharedBinder"), "SharedBinder");
const Events = lz(() => import("./pages/community/Events"), "Events");
const SellTrade = lz(() => import("./pages/shop/SellTrade"), "SellTrade");
const EventPage = lz(() => import("./pages/community/Events"), "EventPage");


function Page() {
  const { path, query } = useLocation();
  const { t } = useI18n();
  if (path === "/") return <Home />;
  if (path === "/account") return <Account />;
  if (path === "/admin") return <Admin />;
  if (path === "/cards") return <DbHome />;
  if (path === "/collection") return <Collection />;
  if (path === "/cart" || path === "/checkout") return <Cart />;
  if (path === "/wishlist") return <Wishlist />;
  if (path === "/support") return <Support />;
  if (path === "/binder") return <Binders />;
  if (path === "/conditions") return <ConditionGuide />;
  if (path === "/unsubscribe") return <Unsubscribe token={query.get("token")} />;
  if (path === "/singles") return <Singles />;
  if (path === "/search") return <SearchPage />;
  if (path === "/events") return <Events />;
  if (path === "/sell-trade") return <SellTrade />;
  if (path === "/conventions") return <Conventions />;
  if (path === "/order/success") return <OrderResult ok orderNo={query.get("order")} />;
  if (path === "/order/cancelled") return <OrderResult ok={false} />;
  if (path === "/order/track") return <TrackPage />;
  let m = matchPath("/cards/set/:id", path);
  if (m && /^\d+$/.test(m.id)) return <SetPage key={m.id} id={Number(m.id)} />;
  m = matchPath("/cards/card/:id", path);
  if (m && /^\d+$/.test(m.id)) return <CardPage key={m.id} id={Number(m.id)} />;
  m = matchPath("/cards/:game", path);
  if (m) return <SetBrowser key={m.game} game={m.game} />;
  m = matchPath("/product/:slug", path);
  if (m) return <ProductPage key={m.slug} slug={m.slug} />;
  m = matchPath("/binder/shared/:token", path);
  if (m) return /^[0-9a-f]{64}$/.test(m.token) ? <SharedBinder key={m.token} token={m.token} /> : <Placeholder notFound />;
  m = matchPath("/binder/:id", path);
  if (m && /^[0-9a-f-]{36}$/i.test(m.id)) return <BinderView key={m.id} id={m.id} />;
  m = matchPath("/events/:slug", path);
  if (m) return <EventPage key={m.slug} slug={m.slug} />;
  m = matchPath("/info/:page", path);
  if (m) return <InfoPage key={m.page} slug={m.page} />;
  const listing = listingFor(path, query, t);
  if (listing) return <Listing key={path + query.toString()} config={listing} />;
  return <Placeholder notFound />;
}

// After the first page is shown, quietly load the Single cards list in the background – opening
// "Single cards" is then instant (also on the first visit).
if (typeof window !== "undefined") {
  // without the bulk cards (they only load when "under €1" is switched on)
  const go = () => void prefetch("singles-main", fetchSinglesMain);
  const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  window.addEventListener("load", () => (idle ? idle(go, { timeout: 4000 }) : window.setTimeout(go, 2500)), { once: true });
}

/** Shown to signed-in admins while visitors still see the countdown. */
function LaunchAdminBar() {
  const { t } = useI18n();
  return (
    <p className="bg-night px-4 py-2 text-center text-[13px] font-semibold text-night-ink">
      {t("launch.adminBar")} <a href="#/admin?tab=launch" className="underline underline-offset-2">Admin → Launch countdown</a>
    </p>
  );
}

export function App() {
  const { path } = useLocation();
  usePokedex(); // loads the multilingual Pokémon names once (search + Latin names of Japanese cards)
  // Launch countdown (owner, 29 Dec 2026): visitors see only the countdown until it reaches zero.
  // Admin and account pages stay reachable so an admin can sign in; signed-in admins see the normal shop.
  const launch = useLaunch();
  const admin = useIsAdminState();
  const [opened, setOpened] = useState(false);
  if (path === "/launch" && launch) return <LaunchPage launch={launch} preview onOpen={() => { location.hash = "#/"; }} />;
  const closed = !!launch && !opened && isClosed(launch);
  if (launch === null) return <div className="surface-night min-h-dvh" />; // first visit, answer not there yet (max ~2.5 s)
  if (closed && path !== "/admin" && path !== "/account") {
    if (admin === null) return <div className="surface-night min-h-dvh" />;
    if (!admin) return <LaunchPage launch={launch} onOpen={() => setOpened(true)} />;
  }
  // Binder print / PDF view: only the binder pages, no shop header or footer.
  const print = /^\/binder\/([0-9a-f-]{36})\/print$/i.exec(path);
  if (print) return <Suspense fallback={null}><BinderPrint id={print[1]} /></Suspense>;
  return (
    <div className="flex min-h-dvh flex-col">
      {/* Skip link: a button, because "#main" would be read as a route by the hash router. */}
      <button
        onClick={() => document.getElementById("main")?.focus()}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:shadow-pop"
      >
        Zum Inhalt springen
      </button>
      {closed && admin && <LaunchAdminBar />}
      <TopBar />
      <StickyTop />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Suspense fallback={<div className="container-x py-16"><div className="mx-auto h-1 w-40 overflow-hidden rounded-full bg-sunken"><div className="h-full w-1/3 animate-[loadbar_1s_ease-in-out_infinite] rounded-full bg-brand" /></div></div>}>
          <ErrorBoundary key={path}>
            <Page />
          </ErrorBoundary>
        </Suspense>
      </main>
      <Footer />
      <OfflineBar />
    </div>
  );
}
