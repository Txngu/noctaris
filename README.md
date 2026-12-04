# Noctaris Trading Cards – Online Shop

React + TypeScript + Vite + Tailwind. Data in Supabase (free plan). Hosted on GitHub Pages (free). Payments via Stripe (fee per sale only).

## Status
- ✅ Design system (light + dark), DE/FR/EN, header, menu, footer, mobile menu
- ✅ Homepage
- ✅ Database schema with security rules (`supabase/schema.sql`)
- ✅ Kartendatenbank + collection tracker (see below)
- ⏳ Next: category page, Einzelkarten, product page, cart & Stripe checkout, events, conventions, account, admin

Pages not built yet show a "being built" page – no dead links.

## Run locally
```bash
npm install
npm run dev   # uses the Supabase project in .env.development
```
Without Supabase keys the site still runs and shows "shop not connected" instead of products.

## Set up Supabase (free)
1. Create a project at supabase.com.
2. SQL Editor → paste `supabase/schema.sql` → Run.
3. URL + publishable key are already in `.env.production` / `.env.development`.
4. To make yourself admin: sign up on the site, then in Table Editor → `profiles` set `is_admin = true`.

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

## Placeholders to replace
- Logo: `src/components/layout/Logo.tsx`
- Hero / tile artwork: `src/data/art.ts` (currently real card images from TCGdex and Scryfall)
- Social links and support email: `src/config.ts` (empty = hidden)
