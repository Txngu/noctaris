// Old German addresses → English (src/lib/routes.ts). Old links in e-mails, Stripe and bookmarks must keep working.
import assert from "node:assert/strict";
import { englishAddress as e, INFO_PAGE } from "../src/lib/routes.ts";
let n = 0; const t = (_, f) => { f(); n++; };
t("singles + filters", () => assert.equal(e("/einzelkarten", "spiel=pokemon&sprache=EN&seite=2&ansicht=liste&lager=1"), "/singles?game=pokemon&lang=EN&page=2&view=list&stock=1"));
t("product", () => assert.equal(e("/produkt/mew-ex-123", ""), "/product/mew-ex-123"));
t("stripe success", () => assert.equal(e("/bestellung/erfolg", "session_id=cs_1&order=N-1"), "/order/success?session_id=cs_1&order=N-1"));
t("card db", () => assert.equal(e("/karten/karte/123", ""), "/cards/card/123"));
t("set", () => assert.equal(e("/karten/set/55", "lager=1"), "/cards/set/55?stock=1"));
t("game page", () => assert.equal(e("/spiel/onepiece/sealed", ""), "/game/onepiece/sealed"));
t("games (not game)", () => assert.equal(e("/spiele", ""), "/games"));
t("unsubscribe e-mail", () => assert.equal(e("/abmelden", "token=abc"), "/unsubscribe?token=abc"));
t("accessory", () => assert.equal(e("/zubehoer/deckboxen", ""), "/accessories/deckboxes"));
t("info", () => { assert.equal(e("/info/agb", ""), "/info/terms"); assert.equal(INFO_PAGE.terms, "agb"); });
t("search", () => assert.equal(e("/suche", "q=Mew"), "/search?q=Mew"));
t("already English", () => { assert.equal(e("/singles", "game=pokemon"), null); assert.equal(e("/", ""), null); assert.equal(e("/sealed", "q=x"), null); });
t("no partial word", () => assert.equal(e("/kontoauszug", ""), null));
console.log(`routes: ${n} tests passed`);
