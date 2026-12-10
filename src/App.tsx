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
import { Support } from "./pages/Support";
import { Home } from "./pages/Home";
import { Placeholder } from "./pages/Placeholder";
import { Account } from "./pages/Account";
import { DbHome } from "./pages/db/DbHome";
import { SetBrowser } from "./pages/db/SetBrowser";
import { SetPage } from "./pages/db/SetPage";
import { CardPage } from "./pages/db/CardPage";
import { Collection } from "./pages/db/Collection";
import { useI18n } from "./lib/i18n";
import { Listing } from "./pages/shop/Listing";
import { listingFor } from "./pages/shop/listings";
import { ProductPage } from "./pages/shop/ProductPage";
import { Cart, OrderResult } from "./pages/shop/Cart";
import { Wishlist } from "./pages/shop/Wishlist";
import { Singles } from "./pages/shop/Singles";
import { Events, EventPage } from "./pages/community/Events";
import { Conventions } from "./pages/community/Conventions";
import { InfoPage } from "./pages/InfoPage";
import { Admin } from "./pages/admin/Admin";
import { Binders } from "./pages/binder/Binders";
import { ConditionGuide } from "./pages/ConditionGuide";
import { Unsubscribe } from "./pages/Unsubscribe";
import { BinderView } from "./pages/binder/BinderView";
import { BinderPrint } from "./pages/binder/BinderPrint";
import { SharedBinder } from "./pages/binder/SharedBinder";
import { usePokedex } from "./data/pokedex";

function Page() {
  const { path, query } = useLocation();
  const { t } = useI18n();
  if (path === "/") return <Home />;
  if (path === "/konto") return <Account />;
  if (path === "/admin") return <Admin />;
  if (path === "/karten") return <DbHome />;
  if (path === "/sammlung") return <Collection />;
  if (path === "/warenkorb" || path === "/kasse") return <Cart />;
  if (path === "/wunschliste") return <Wishlist />;
  if (path === "/support") return <Support />;
  if (path === "/binder") return <Binders />;
  if (path === "/zustaende") return <ConditionGuide />;
  if (path === "/abmelden") return <Unsubscribe token={query.get("token")} />;
  if (path === "/einzelkarten") return <Singles />;
  if (path === "/events") return <Events />;
  if (path === "/conventions") return <Conventions />;
  if (path === "/bestellung/erfolg") return <OrderResult ok orderNo={query.get("order")} />;
  if (path === "/bestellung/abbruch") return <OrderResult ok={false} />;
  let m = matchPath("/karten/set/:id", path);
  if (m && /^\d+$/.test(m.id)) return <SetPage key={m.id} id={Number(m.id)} />;
  m = matchPath("/karten/karte/:id", path);
  if (m && /^\d+$/.test(m.id)) return <CardPage key={m.id} id={Number(m.id)} />;
  m = matchPath("/karten/:game", path);
  if (m) return <SetBrowser key={m.game} game={m.game} />;
  m = matchPath("/produkt/:slug", path);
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

export function App() {
  const { path } = useLocation();
  usePokedex(); // loads the multilingual Pokémon names once (search + Latin names of Japanese cards)
  // Binder print / PDF view: only the binder pages, no shop header or footer.
  const print = /^\/binder\/([0-9a-f-]{36})\/print$/i.exec(path);
  if (print) return <BinderPrint id={print[1]} />;
  return (
    <div className="flex min-h-dvh flex-col">
      {/* Skip link: a button, because "#main" would be read as a route by the hash router. */}
      <button
        onClick={() => document.getElementById("main")?.focus()}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:shadow-pop"
      >
        Zum Inhalt springen
      </button>
      <TopBar />
      <StickyTop />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Page />
      </main>
      <Footer />
    </div>
  );
}
