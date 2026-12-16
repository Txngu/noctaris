# Noctaris Trading Cards – Online Shop

React + TypeScript + Vite + Tailwind. Data in Supabase (free plan). Hosted on GitHub Pages (free). Payments via Stripe (fee per sale only).

## Status
- ✅ Homepage, category pages (Pokémon/One Piece/Magic/Yu-Gi-Oh! sealed, accessories, new, deals, pre-orders, graded, search)
- ✅ Product page, wishlist, Einzelkarten, cart & checkout (Stripe), order confirmation
- ✅ Events calendar + sign-up, conventions (list + map), info/legal pages + contact form
- ✅ Kartendatenbank + collection tracker
- ✅ Admin area (/#/admin): products, orders, events, conventions, locations, discount codes, shipping, settings, pages, reviews, messages, newsletter

## Run locally
```bash
npm install
npm run dev   # uses the Supabase project in .env.development
```
Without Supabase keys the site still runs and shows "shop not connected" instead of products.

## Set up Supabase (free)
1. SQL Editor → run these files in this order (each once): `schema.sql`, `catalog.sql`, `grants.sql`, `shop2.sql`, `shop3.sql`, `shop4.sql`, `shop5.sql`, `shop6.sql`, `shop7.sql`, `shop8.sql`, `shop9.sql`, `shop10.sql`, `shop11.sql`, `shop12.sql`, `shop13.sql`, `shop14.sql` (and once `remove-pocket.sql`).
2. URL + publishable key are already in `.env.production` / `.env.development`.
3. Make yourself admin: create an account on the site, then Table Editor → `profiles` → set `is_admin = true` for it. Then open `/#/admin`.

## Payments with Stripe (fee per sale, no monthly cost)
1. Create a Stripe account; stay in **test mode** first.
2. Supabase → Edge Functions → Deploy a new function → via editor:
   - `create-checkout` → paste `supabase/functions/create-checkout/index.ts`
   - `stripe-webhook` → paste `supabase/functions/stripe-webhook/index.ts`
   - For both: turn OFF "Verify JWT" (the new publishable keys are not JWTs).
3. Supabase → Edge Functions → Secrets: `STRIPE_SECRET_KEY` = Stripe secret key (`sk_test_…`).
4. Stripe → Developers → Webhooks → Add endpoint:
   `https://ioyqmtuctdzzpjonpyfw.supabase.co/functions/v1/rapid-api`
   Events: checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed.
   Copy the signing secret (`whsec_…`) → Supabase secret `STRIPE_WEBHOOK_SECRET`.
5. Stripe → Settings → Payment methods: switch on cards, Apple Pay, Google Pay, Klarna. Settings → Emails: turn on receipts.
6. Test with card 4242 4242 4242 4242. When everything works, switch Stripe to live mode and replace both secrets with the live ones.

Free plan limits: 500 MB database, 1 GB images, 5 GB traffic per month, 2 active projects. A project pauses after 7 days without any activity.

## Publish on GitHub Pages
1. Push this folder to a GitHub repo.
2. Settings → Pages → Source: **GitHub Actions**.
3. Every push to `main` builds and publishes the site.

## Kartendatenbank (card database)
7 games: Pokémon (EU + AS tabs), Yu-Gi-Oh!, One Piece, Magic, Lorcana, Digimon, Riftbound.
Data is copied weekly into your own database by `.github/workflows/card-sync.yml`; the site only reads your database.

Setup (once):
1. Supabase → SQL Editor → run `supabase/catalog.sql` (after `schema.sql`).
2. GitHub repo → Settings → Secrets and variables → Actions → New repository secret
   Name `SUPABASE_SECRET_KEY`, value = your `sb_secret_…` key. Never put this key in code or chat.
3. GitHub → Actions → "Card database sync" → Run workflow. First run takes about 1–2 hours.
4. Supabase → Authentication → URL Configuration → Site URL = your GitHub Pages address (for sign-up emails).

Sources and limits: see the project doc "Card Database API Findings".
Prices: Cardmarket EUR (Pokémon, Magic, Yu-Gi-Oh! per card name); One Piece and Lorcana USD converted
to EUR with the ECB rate and marked "converted"; Digimon and Riftbound have no price source.
Weekly price history is kept for 1 year for cards that are in someone's collection or wanted list.

## Inventory & Excel import
- Admin → **Inventory**: stock overview, low/sold-out filters, quick stock edits, stock history (every change with reason), recent imports, online sales as CSV for the "Verkäufe" sheet.
- Admin → **Excel import**: upload .xlsx/.csv → choose sheets and columns → mode (A add / B update / C stock only / D sync) → Set or Add stock → preview → confirm.
- Matching: SKU first, then card database link + language + condition + variant. Duplicate SKUs in the file are skipped, never guessed.
- Bulk files (one row per copy) are counted per card key; prices come from the bulk price list (rarity, then variant).
- Notes from the Excel are saved as internal admin notes (table product_private, admins only – customers never see them). A note no longer hides the product; only rows without a price are saved as admin-only.
- Purchase price, storage place, owner and notes are kept in `product_private` (admins only).

## Restock e-mails
- Wishlist item goes from "not available" to "in stock" → one e-mail per customer is queued (`restock_notifications`), never twice for the same restock.
- Edge Function `send-restock` sends them via Resend (free plan) – secrets `RESEND_API_KEY`, `MAIL_FROM`, `SITE_URL`, `CRON_SECRET`; Verify JWT off. Without a key nothing is sent and admin shows "not set up".
- Put the function's real slug in `src/config.ts` (`FUNCTIONS.restockMail`). GitHub Action `restock-mail.yml` runs every 30 min (secrets `RESTOCK_FUNCTION_URL`, `CRON_SECRET`).
- Customers switch it off in their account, on the wishlist or via the link in the e-mail (`/#/abmelden?token=…`).

## Prices shown to customers
Only Noctaris' own selling prices (cheapest copy in stock). External market prices (Cardmarket, TCGplayer …) are not stored, loaded or shown anywhere – also not for admins (shop16.sql).

## Placeholders to replace
- Logo: `src/components/layout/Logo.tsx`
- Hero / tile artwork: `src/data/art.ts` (currently real card images from TCGdex and Scryfall)
- Social links and support email: `src/config.ts` (empty = hidden)

## Colour palettes (themes)

Three palettes for the same site live in `public/themes/`: `holo-vault.json` (default), `collectors-plum.json`, `soft-lavender.json`.
Each has the 4 main colours (`base`), a `light` and a `dark` version, and optional proposal colours (`palette`) and `foil` colours.

- **Make a palette live:** replace the content of `public/themes/active-theme.json` with one of the palette files (or upload that file under the name `active-theme.json`) and commit. The site rebuilds (≈2 min).
- **Safety:** `npm run build` first runs `scripts/validate-themes.mjs`. If any theme file is invalid (missing token, wrong HEX), the build stops and the live site keeps its current palette. In the browser an invalid file is ignored as well (last working palette stays).
- **Compare / preview:** open the site with `?theme=collectors-plum` (or `soft-lavender`, `holo-vault`). Only that browser changes; a bar at the bottom switches palettes and light/dark. `?theme=live` ends it. Admin → Design shows all palettes, checks them and copies preview links.
- **New palette later:** add `my-theme.json` with the same fields and list it in `public/themes/index.json`.
- Components never use raw colours: they use the tokens in `src/styles/index.css` (`brand`, `accent`, `night`, `ok`, `sale`, `low` …), which come from the active palette.


## Card images & set logos – CardCorpus
The data update (`sync`, step "images") also uses CardCorpus (cardcorpus.com, free, CC BY 4.0, no key).
It only fills what is missing: card pictures, set logos and set symbols. It never changes anything you uploaded
in the admin, and it replaces a picture borrowed from another language with the card's own picture.
A set or card is only used when code/name, card count or date and card number + name all agree.
The licence requires the credit "Card data: CardCorpus (CC BY 4.0)" – it is in the footer, please keep it.


## Accounts: sign-up, confirmation e-mails, password reset (Supabase settings)
The website side is done (sign-up, sign-in, "Forgot password?", new password, resend confirmation).
E-mails are sent by Supabase – these settings are only in your Supabase dashboard:

1. **Authentication → URL Configuration**
   - Site URL: `https://txngu.github.io/noctaris/` (later your own domain)
   - Redirect URLs: add `https://txngu.github.io/noctaris/**` (later also `https://your-domain/**`)
2. **Authentication → Emails → SMTP Settings → Enable custom SMTP.**
   Supabase's built-in mailer is only for testing (very few mails per hour, mainly to your own team), which is why
   confirmation mails did not arrive. Use a real mailbox: the SMTP data of your hosting mailbox (e.g. register.lu),
   or a free sender such as Brevo (300 mails/day) or Resend (100/day). Sender: e.g. `noreply@your-domain`.
3. **Authentication → Rate Limits:** after SMTP is set, raise "emails per hour" (e.g. 30).
4. **Authentication → Providers → Email:** keep "Confirm email" ON. Email OTP expiration: 3600 s (1 hour) or less.
5. Optional but recommended – **Authentication → Emails → Templates** (lets links work in any browser):
   - Confirm signup link: `{{ .SiteURL }}?token_hash={{ .TokenHash }}&type=email`
   - Reset password link: `{{ .SiteURL }}?token_hash={{ .TokenHash }}&type=recovery`
   Without this, the default links still work but must be opened in the same browser where they were requested.

How it is protected: a reset link goes only to the account's own mailbox, works once and expires; "Forgot password"
answers the same whether an account exists or not; after a new password every other device is signed out.
Accounts created while e-mails did not work show "Waiting for verification" in Supabase → Users. Once SMTP works,
those customers can press "Send the confirmation email again" on the sign-in page. Do not confirm or change them by hand.

## Pokémon names in German/French (search)
The card update (step `pokedex`, also part of the weekly full run) stores the official Pokémon names in EN/DE/FR/JA
from PokéAPI data in the table `pokemon_names`. Searching "Glurak" (German site) or "Dracaufeu" (French site) finds the
English "Charizard" products/cards. English stays the master name; Excel imports are not changed. Run it once now:
Actions → Card database sync → Run workflow → Sources: `pokedex`.

## Sealed products and their set
The shop's Set filter lists every set that has products (from the product's "Set" field). Admin → **Sealed sets**
shows every sealed product without a set, with a suggestion from the card database – check and save.


## Card pictures from picture providers (pictures only – never prices)
Admin → **Card pictures**. Providers fill what is missing: set logos, card pictures, pictures borrowed from another
language, and German/French/Italian/Spanish/Portuguese pictures of cards we have in stock. Pictures uploaded in the
admin are never replaced. Prices from these APIs are dropped as soon as a response arrives and are never stored.

| Provider | Status | Why |
|---|---|---|
| PokéWallet | **on** | Terms allow commercial use on the free plan; credit "Data by PokéWallet" (shown in the footer). Free: 100 requests/hour, 1,000/day |
| APITCG | off | Docs give no commercial/image-rights terms; pictures come from TCGplayer's CDN. Free: 1,000 requests/month |
| TCGAPI.dev | off | Free/Hobby/Starter are non-commercial; a shop needs Pro ($49.99/month) |

A provider can only be switched on in the admin after its licence is marked as OK in the database (`commercial_ok`,
set by SQL after checking the terms) – the database refuses anything else.

Setup: create a free key at pokewallet.io → GitHub → Settings → Secrets and variables → Actions → New repository
secret `POKEWALLET_API_KEY`. The workflow **Card pictures** (`.github/workflows/card-pictures.yml`) then runs every
3 hours with up to 90 requests (`PICTURE_BUDGET`) and stops at 400 MB of stored pictures (`PICTURE_STORAGE_MB`;
Supabase Free has 1 GB storage in total). Pictures are stored once in the `card-images` bucket under `pokewallet/`.
Unsure matches (several printings with the same number, sets sharing a code) are never used automatically –
they wait in Admin → Card pictures until you pick the right one.

## Binder sharing, personal prices, custom colours (shop14.sql)

- **Sharing:** a binder is private until its owner switches on “Anyone with the link”. The link holds a random
  64-character token; the database only compares its SHA-256 hash. “New link” stops the old one at once, “Stop sharing”
  stops all. Visitors can only read (function `binder_shared`) – never change anything. Prices are hidden unless the owner switches them on.
- **Card copies:** every card in a binder has its own id (`binder_slots.uid`), so sorting, moving and removing can never mix up two copies.
- **Personal prices** (“My price”) belong to one copy in one binder. They never touch shop prices, cart or checkout.
  “View on Cardmarket” opens the user’s saved product link, or a clearly labelled Cardmarket search (no prices are fetched).
- **Colours:** presets or any `#RRGGBB`.
- After running shop14.sql, run **Actions → Card database sync → Run workflow** with `pokedex` once
  (adds Italian, Spanish, Korean, Chinese and romanised Japanese Pokémon names to the search).

## Binder capacity, list import, Needs attention (shop15.sql)
- Run **shop15.sql** in the Supabase SQL editor after shop14.sql. Then upload the new files (the deploy installs `pdfjs-dist` itself).
- **Capacity** = pages × places per page, max 100 pages (6×6 → 3,600 cards). Changing the layout never deletes cards. Set binders pick the smallest layout that fits.
- **Import list** (binder toolbar): PDF with text, Excel (.xlsx), CSV. Every row needs **card name + set (name or code) + card number**. Only exactly found cards are imported; everything else is shown with a reason and can be fixed in the dialog or downloaded as CSV. Files are read only in the browser – nothing is sent to other services. Scanned PDFs (no text) cannot be read (no OCR).
- **Max EK** is stored as its own field (maximum purchase price), never as the selling price. Percentages are kept as written.
- **Cardmarket**: a card opens an exact Cardmarket page only when a verified link was saved (by you, by import, or by an admin "for all"). Otherwise it opens a clearly labelled Cardmarket search. No IDs are guessed, nothing is scraped.
- **Needs attention** now includes the old "Sealed sets" page, with filters for game, category and issue.

## No Asian characters on the site (shop17.sql)
- Run **shop17.sql**, then **Actions → Card database sync → Run workflow** with `names` once (it also runs after every Pokémon sync).
- `names` copies the **official English card names** of Japanese/Asian printings from CardCorpus (CC BY 4.0, same credit in the footer) – e.g. シロナのミカルゲ → "Cynthia's Spiritomb". Only taken when set, number and original name agree. The original name stays in the database (search still works with Japanese names).
- Until then, names are built from the Pokédex + fixed pieces (trainer names, Mega, regional forms). Sets without a verified English name show their set code.
- Import also understands: one column "Set / Nr." ("EVS 215", "CRZ GG69", "PROMO SWSH180"), sub-sets (Trainer Gallery, Galarian Gallery, Shiny Vault, Celebrations Classic Collection), section lines like "S-Tier | EK-Limit 80%" (the % is kept for the rows below), price ranges ("100-180" → kept in the note, no price guessed) and empty fields ("____", "offen").

## Card linking (shop18.sql)
- Run **shop18.sql**. Admin → **Card linking** lists every single card without a link to the card database (the "In stock, not linked" number in Card pictures is clickable and opens it).
- Each product is checked set → collector number → name and gets the real reason (set only in another language, number not in the catalogue, name differs, set probably wrong, reprint numbering, missing data, no catalogue for the game) plus what to change.
- Actions: Link to this card, Apply suggested correction (shows every field before saving; never card language, variant, price or stock), Search card database, Retry automatic matching, Unlink, Report missing catalogue card, bulk "Link verified matches" (only exactly one card fitting set + number + name).
- Linking changes only products.card_id (checked: price and stock are returned unchanged) and is logged in product_link_log. Only admins can link.
- The same check is in the product form (singles) and the Excel import uses the same set-code rules.

## PokéWallet (shop19.sql) – free plan only
1. Run **shop19.sql** in Supabase.
2. GitHub: create `.github/workflows/pokewallet.yml` (from the zip – the web upload skips the `.github` folder) and delete `card-pictures.yml` (its work is now part of the hourly job).
3. The secret `POKEWALLET_API_KEY` stays where it is (GitHub Secrets). Nothing else is needed – no Edge Function, no browser key.
- **One shared budget**: every PokéWallet request (queue and pictures) is reserved in the database first (`pw_reserve`, with a lock): never more than 100/hour and 1,000/day in total, background share configurable (default 80/800). After a 429 everything pauses until the next full hour.
- **Hourly job** (`sync/run.mjs pwqueue pictures`): set lists of all 7 games → cards of the sets (stocked/unlinked first) → pictures and set logos (stocked first). It stops at the budget and continues there next hour.
- **Shop and customers never call PokéWallet** – they read our database. No prices are requested or stored.
- **Admin → PokéWallet API Management**: overview, usage, queue, coverage, missing images, unmatched inventory, set list (aliases, CSV export), cache, settings.
- **Old sources** (TCGdex, CardCorpus, pokemontcg.io data, PokéAPI, Scryfall, YGOPRODeck, OPTCG, Lorcast, digimoncard.io, Riftcodex) keep running until you switch them off in Settings → “Old data sources still on”. Their stored data is never deleted.

## Set mapping, card recheck, honest "Needs attention" (shop20.sql)
1. Run **shop20.sql** in Supabase (after shop19.sql). It also fixes the Team Rocket's Wobbuffet link (FR promo → SVP #203).
2. Deploy the site. Then **Admin → Needs attention → “Recheck all card links”** once.
- **Set = code + language.** Excel import: Set-Code + language → Sets sheet → PokéWallet Set ID → our set; then aliases; then the name, always inside the same language group (EN/DE/FR/IT/ES · JP · ZH · KO). Never across languages.
- **Set mapping (JSON)**: Admin → PokéWallet API → Set management → “Import set mapping (JSON)”. Re-import updates, never duplicates; “Lock as checked” rows are never changed.
- **Wrong cards are found.** A link counts as wrong when the Pokémon differ (Wobbuffet ≠ Meowth), when another card of the set has exactly the product's name, or (Pokémon) when set/language differ. Owner prefixes like “Team Rocket's” never prove the same card. Freely translated trainer names (“Nemona's Rucksack” = “Nemona's Backpack”) stay linked.
- **After every Excel import** the created/changed card products are rechecked: sure cards are linked/relinked, a link to another Pokémon is removed (no picture is better than a wrong one), the rest is listed in Needs attention with the reason and date. Stock, prices, SKU and product IDs are never touched.
- **SKU changed because the set was corrected** (e.g. PKM-DRI-… → PKM-SVP-…): the import finds the old product by name + number + language + condition + variant and updates it – no duplicate.
- **Needs attention is calculated live**: an issue disappears as soon as the data is right. New: “Linked to the wrong card”; unlinked cards show their last check; a failed run disappears once a later run of the same job succeeded. Buttons: Recheck (one product), Recheck all card links.
- Mode C (stock only) and D (sync) never change names/sets – rows whose set/number/name differ from the shop say so; use mode B to correct them.

## shop21.sql – PokéWallet admin "statement timeout"
Run **shop21.sql** once if Admin → PokéWallet API shows "canceling statement due to statement timeout". Adds indexes and reads the very large totals (all cards, all PokéWallet cards) from table statistics instead of counting every row. Changes no data.

## Product photos: thumbnail + main picture (Dec 2026)
- Every uploaded photo is stored twice as WebP: main picture (max 1600 px, product page/zoom) and thumbnail (480 px, lists, search, cart, hover preview). The thumbnail path travels in the URL fragment (`…/abc.webp#thumb=p/…/abc.thumb.webp`) – no database change.
- Admin → Products → product: drop photos on the box, paste with Ctrl+V or click. “Own thumbnail” uses another picture as thumbnail; “Make thumbnail” adds one to older photos. Bulk: Admin → Missing images → “Make thumbnails for older product photos”.
- Signed in as admin, the singles table on a product page shows an “add photo” button next to the camera icon – drop or pick the photo of that exact copy, saved at once.
- Fix: pictures already in the browser cache stayed invisible until the page was opened again (onLoad fired before React listened). CardImage now checks the finished state after each render.

## Excel import: changed SKUs, duplicates, B + add (Dec 2026)
- The SKU in the Excel is built from set code + number + language …; correcting a set or number gives a new SKU. Such rows are no longer created as new products blindly: old products whose SKU is no longer in the file (same name, language, condition, variant) are offered under “Choose” – pick the old product to update it, or “New product”.
- Duplicates already created by an earlier import are listed above the preview table (“N duplicates from an earlier import”): Merge = the old product (orders, photos, links) takes SKU, set, number, stock and price of the copy; the copy is archived with stock 0 (nothing deleted).
- Mode B can now also add new rows (“Also add products that are not in the shop yet”).

## Chinese sets from PokéWallet, Classic Collections (Dec 2026)
- Chinese PokéWallet sets are now matched only with our Chinese sets (before: compared with English sets).
- PokéWallet sets our database lacks but your products use (same code + language, e.g. 151C "Pokemon 151 (Chinese)", CBB2C, CBB3C) are created automatically on the next "list of sets" run; the hourly job then adds their cards and pictures.
- Classic Collections: products keep the original print number ("UF 108/115"); import and card linking now match by the exact name inside the Classic Collection (one card per name).
- Card language "CH"/"CHN"/"Chinesisch" counts as Chinese.

## Dec 15 review
- Admin sidebar grouped: Shop & orders · Cards & pictures · Customers · Events & content (groups fold; the current page's group is always open).
- shop22.sql: Card Sets page loaded ~3 s (counted every card row) – now sums the set totals.
- Singles page on phones: filters fold away (button “Filters”), cards are visible at once.
- Home hero: text and card pictures overlapped on tablets/small laptops – pictures now from 1024 px.
- Card linking also lists graded slabs (they need set + number in the Slabs sheet, columns C–E).
- Singles table (admin): pencil next to the camera opens the product's photo editor (order, own thumbnail, remove).

## Picture languages & set mapping (shop23)

- The card language of a product never changes – only the picture shown can come from another language.
- EU languages (DE, FR, IT, ES, PT, NL, PL …) → English picture. JP → Japanese. KO / TH / ID → Japanese reference picture. ZH → Chinese, else Japanese reference.
- A reference picture is stored in `products.ref_card_id` (picture only). `card_id` stays the real printing. Admin: Card linking → "Reference picture (Japanese)" to set, change or remove it. The product page says which language the picture is.
- Needs Attention counts **issues** – one product can have two issues (e.g. unlinked + no picture). The page also shows the number of different products.
- Admin → PokéWallet → **Set mapping (Cardmarket ↔ PokéWallet)**: status (verified / needs review / ambiguous / unmapped), our products per set, filters (promo, in stock, unlinked), save = locked as verified, and the products of that set are rechecked right away. Automatic runs never change verified mappings.
- Excel: a corrected set code makes a new SKU. Import mode B then offers the old product under "Choose" (cards and now also sealed products) – pick it so the product is updated, not duplicated.

## Import: keep what you edited (shop25)

- Card links you set by hand (Card linking / product editor) are locked. The recheck after an import does not touch them and the import does not overwrite them – unless the Excel changes the card itself (set, number, name or language); then the lock is removed and the card is checked again.
- Import mode B, preview filter **Shop ≠ Excel**: for every field that differs (SKU, name, set, number, language, condition, variant, price, card link) choose "Shop" (keep my value) or "Excel". Per-product choices are remembered for the next imports (product_private.keep_fields, admins only). Above the list you can keep a field for all products at once.

## shop26 (admin check-up)

- Sealed products with only a set code get the set name from the card database (import + one-time fill of empty set names).
- Needs Attention counts each problem once (includes shop24).
- Merging duplicates never wipes values of the old product; merged copies (…~dup-…) are hidden in Products and Inventory.
- Card linking no longer lists Korean/Chinese/Thai cards that already show a Japanese reference picture.

## Card sources (shop27): PokéWallet · CardCorpus · TCGdex

- One card database in the middle. Sources never talk to each other; each maps into it: `set_xref`, `card_xref`, `pw_cards.card_id`.
- One collector-number rule: `src/shared/cardNumber.mjs` (JS) = `card_number_key()` (SQL). Tests: `node tests/cardNumber.test.mjs`.
- Pokédex check: same set + number but another Pokémon → nothing changed, `source_conflicts` → Needs Attention "Sources disagree".
- Cards are only added through `catalog_add_cards` (one number = one card, never replacing).
- CardCorpus: `src/shared/cardcorpus.mjs` (admin page + weekly `sync/sources/cardcorpus.mjs`). New sets always need approval; missing cards of known sets need approval unless "Add missing cards automatically" is on; pictures/logos only with "Use CardCorpus pictures" (licence covers data only).
- Admin → PokéWallet API → "All card sources"; Card linking: "Load missing cards of <set>" button.
- Unlinked products are rechecked automatically when new cards arrive (Needs Attention).
