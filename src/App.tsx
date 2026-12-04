import { useLocation, matchPath } from "./lib/router";
import { TopBar } from "./components/layout/TopBar";
import { Header } from "./components/layout/Header";
import { MainNav } from "./components/layout/MainNav";
import { Footer } from "./components/layout/Footer";
import { Home } from "./pages/Home";
import { Placeholder } from "./pages/Placeholder";
import { Account } from "./pages/Account";
import { DbHome } from "./pages/db/DbHome";
import { SetBrowser } from "./pages/db/SetBrowser";
import { SetPage } from "./pages/db/SetPage";
import { CardPage } from "./pages/db/CardPage";
import { Collection } from "./pages/db/Collection";

/** Routes that exist in the plan but are built in later stages. */
const PLANNED = [
  "/spiele", "/spiel/:game", "/spiel/:game/sealed", "/einzelkarten", "/graded",
  "/zubehoer", "/zubehoer/:kind", "/neuheiten", "/angebote", "/pre-orders",
  "/produkt/:slug", "/suche", "/wunschliste", "/warenkorb", "/kasse",
  "/events", "/events/:slug", "/conventions", "/info/:page",
];

function Page() {
  const { path } = useLocation();
  if (path === "/") return <Home />;
  if (path === "/konto") return <Account />;
  if (path === "/karten") return <DbHome />;
  if (path === "/sammlung") return <Collection />;
  let m = matchPath("/karten/set/:id", path);
  if (m && /^\d+$/.test(m.id)) return <SetPage key={m.id} id={Number(m.id)} />;
  m = matchPath("/karten/karte/:id", path);
  if (m && /^\d+$/.test(m.id)) return <CardPage key={m.id} id={Number(m.id)} />;
  m = matchPath("/karten/:game", path);
  if (m) return <SetBrowser key={m.game} game={m.game} />;
  if (PLANNED.some((p) => matchPath(p, path))) return <Placeholder />;
  return <Placeholder notFound />;
}

export function App() {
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
      <Header />
      <MainNav />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Page />
      </main>
      <Footer />
    </div>
  );
}
