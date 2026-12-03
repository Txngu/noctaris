# Noctaris Trading Cards – Online Shop

React + TypeScript + Vite + Tailwind. Data in Supabase (free plan). Hosted on GitHub Pages (free). Payments via Stripe (fee per sale only).

## Status
- ✅ Design system (light + dark), DE/FR/EN, header, menu, footer, mobile menu
- ✅ Homepage
- ✅ Database schema with security rules (`supabase/schema.sql`)
- ⏳ Next: category page, Einzelkarten, product page, cart & Stripe checkout, events, conventions, account, admin

Pages not built yet show a "being built" page – no dead links.

## Run locally
```bash
npm install
cp .env.example .env.local   # add your Supabase URL + anon key
npm run dev
```
Without Supabase keys the site still runs and shows "shop not connected" instead of products.

## Set up Supabase (free)
1. Create a project at supabase.com.
2. SQL Editor → paste `supabase/schema.sql` → Run.
3. Project Settings → API → copy URL and anon key into `.env.local`.
4. To make yourself admin: sign up on the site, then in Table Editor → `profiles` set `is_admin = true`.

Free plan limits: 500 MB database, 1 GB images, 5 GB traffic per month, 2 active projects. A project pauses after 7 days without any activity.

## Publish on GitHub Pages
1. Push this folder to a GitHub repo.
2. Settings → Pages → Source: **GitHub Actions**.
3. Settings → Secrets → Actions: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. Every push to `main` builds and publishes the site.

## Placeholders to replace
- Logo: `src/components/layout/Logo.tsx`
- Hero / tile artwork: `src/data/art.ts` (currently real card images from TCGdex and Scryfall)
- Social links and support email: `src/config.ts` (empty = hidden)
