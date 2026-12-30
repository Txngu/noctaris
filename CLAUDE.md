# CLAUDE.md — Noctaris TCG shop

The owner speaks German/English, is not a developer and wants **short, simple answers** and step-by-step instructions. The owner never has to remind you of anything below — it applies to **every** task automatically.

## 0. Every task, automatically (no reminder needed)
1. **Lessons first:** read `.claude/knowledge/lessons.md` before changing anything, and check the task against it.
2. **Load only the knowledge the task needs** (not every file):

| Task touches… | Read |
|---|---|
| UI, pages, components, texts | `knowledge/design-standards.md` |
| auth, RLS, SQL, payments, stock, uploads, secrets | `knowledge/security.md` |
| code structure, tests, reviews, scripts, queries | `knowledge/engineering.md` |
| Excel import, inventory, storage places | `knowledge/excel-workbooks.md` |
| choosing or doubting a skill | `knowledge/skills-guide.md` |

3. **Pick the skills for the task yourself** using the table in §5 (multi-step → `noctaris-plan`; bug → `systematic-debugging`; logic → `test-driven-development`; SQL → `supabase-postgres-best-practices` + `supabase`; React → `react-best-practices` / `composition-patterns`; UI → `web-design-guidelines` + `ui-ux-pro-max` checks; texts → `taste-copywriting`). Don't wait to be asked.
4. **Respect what exists:** no change to working functionality, prices, data or the Noctaris design/branding unless the task asks for it; reuse existing components and rules (§4).
5. **Verify before reporting** (`verification-before-completion`): run the checks in §4 "Testing", grep that every edit really landed, and report Verified / Static inspection / Assumptions / Not checked.
6. **Learn:** if something went wrong, surprised you, or the owner had to correct you, add one line to `lessons.md` (symptom → cause → rule) in the same delivery. Remove lines that are no longer true.

## 1. What this project is
- Online TCG shop (Pokémon, Yu-Gi-Oh, One Piece, Magic, Riftbound) + card database ("Card Sets"), customer collections, Digital Binders, events/conventions, admin.
- **Stack:** React 19 + Vite 6 + TypeScript + Tailwind v4, hash router (`src/lib/router.tsx`), hosted on **GitHub Pages** (`txngu.github.io/noctaris`). Cloudflare Pages is planned later — do not change hosting until the owner says so.
- **Backend:** Supabase Free (Postgres + RLS + Edge Functions `create-checkout`, `stripe-webhook`). Stripe Checkout. GitHub Actions for card sync (`sync/`, `.github/workflows/`).
- **Addresses and code are English** (owner, 30 Dec 2026): `/singles`, `/cart`, `/cards`, `/product/:slug`, `/game/:game`, `/search`, filters `?game=&lang=&cond=&page=`. Old German addresses (`/einzelkarten`, `/warenkorb` …) are forwarded by `src/lib/routes.ts` (keep that list; never reuse an old name). UI text in `src/locales/{en,de,fr}.ts` (all three always updated together). **Admin pages are English.**
- Single cards page: one tile per card (`src/data/cardGroups.ts`); every physical copy is its own product and its own row on the card page.

## 2. Hard rules (never break, even if asked casually)
- **Secrets:** `sb_secret_…`, Stripe secret / webhook keys, PokéWallet key never in code, files, chat, `VITE_` vars or localStorage. They live only in GitHub Secrets / Supabase Edge Function Secrets. Only the Supabase **publishable/anon** key may be in the frontend.
- **Prices:** customers only ever see Noctaris' own selling price. **Never use pricing data from any API**, never import market prices, never change selling prices, stock, checkout totals or personal binder prices automatically.
- **Data:** no destructive production changes, never delete customer data or inventory without explicit approval, never weaken RLS, never change SKUs / product IDs automatically, never rotate credentials without approval. "Report only" requests change nothing.
- **Free only:** no paid APIs, plugins, hosting or subscriptions; respect PokéWallet free limits (100/h, 1,000/day). Do not invent API capabilities, prices, card IDs or licences. Do not scrape Cardmarket.
- **Images:** no Pokémon TCG Pocket. Japanese pictures may stand in for other Asian printings only when marked as placeholder (`image_note lang:…`). CardCorpus images: permitted commercially; bulk = their Hugging Face archive.
- **Physical storage** (Lagerplatz / Batch / Scan No / picking) is admin-only data (RLS `is_admin()`), never shown to customers. Physical inventory binders ≠ customer Digital Binders.
- **Hosting is GitHub Pages.** Do not deploy to Vercel or change hosting/deploy workflows unless the owner explicitly decides to.
- **Skills:** never install a skill or script that has hooks or runs code automatically without reviewing it; never run untrusted scripts; no new dependencies without approval.
- Never claim the site is "completely secure". Never report success that was not measured. Every report separates **Verified** (check run + output read) · **Static inspection** · **Assumptions** · **Not checked**.
- **Never run experimental or writing SQL against the production Supabase database.** Test SQL on the local Postgres; production changes only through shopNN.sql files the owner runs.

## 3. How to deliver work (owner's workflow)
1. Code change → zip of the repo **without** `node_modules`, `dist`, `.git` → owner uploads to GitHub (Pages deploys).
2. Database change → a new numbered file `supabase/shopNN.sql` (next number after the highest existing one). **Non-destructive, idempotent** (`if not exists`, `create or replace`, `drop policy if exists`), runnable twice. Owner runs it in the Supabase SQL editor. Always say which shopNN files to run, in order.
3. Edge function change → give the file and say "deploy in Supabase → Edge Functions".
4. End every delivery with numbered "What to do" steps and honest test results (what was tested, what was not).

## 4. Engineering standards
**Before coding:** read the existing code around the change; reuse what exists (`useQuery`, `PageHero`, `BackButton`, `button()`/`ButtonLink`, `CardImage`, `StateNotice`, shared modules in `src/shared/`). Ask the owner only when a wrong guess is expensive or a decision is theirs (policy, money, data loss).

**Code**
- TypeScript strict, no `any` unless unavoidable; small reusable components; no duplicated logic.
- One rule = one implementation: search folding `src/shared/searchText.mjs` = SQL `search_fold()`; card numbers `src/shared/cardNumber.mjs` = SQL `card_number_key()`. Change both sides + tests together.
- Data fetching through `src/data/*` + `useQuery` (stale-while-revalidate, dedup). Fetch in parallel (`Promise.all`), page with keyset/indexed queries (anon statement timeout!).
- Every async UI has loading, empty and error states. No decorative buttons.
- New DB columns used by the frontend need a graceful fallback until the SQL ran (pattern: `withPictureFallback`, `withSearchFallback`, "Run supabase/shopNN.sql first" messages).

**Security**
- Every new table: `enable row level security`, explicit policies, `revoke all … from anon` where private, explicit `grant` (forgetting grants broke shop27).
- `security definer` functions: `set search_path = public`, check `is_admin()` for admin RPCs, `revoke … from public` + targeted `grant execute`.
- Never trust the browser: prices, stock and payment state are re-checked server-side (webhook verifies signature, amount, currency, session).
- Untrusted input in PostgREST filters: strip `%,()*` (use `ilikeOr`).

**UI / UX (premium, not generic)**
- Use the existing design tokens (`text-ink`, `text-muted`, `bg-surface`, `bg-sunken`, `border-line`, `text-link`, `bg-ok`, `text-sale`, `text-low`, night colours). No new palettes, no random gradients/glow/glassmorphism, no raw theme hex in components (game banners keep game colours from `GAME_STYLE`).
- Brand colours (designer Sophie, Dec 2026; palette `public/themes/noctaris-brand.json`): Aubergine #2A0F2E + Blush #F6ECF4 lead (~70%), Plum #6B2D73 brand moments (~20%), Legendary orange #FF8A1F only for buy buttons / sale / rare (~8%, always Aubergine text on it), Orchid #C77DBA small details only (~2%). Never: white text on orange, orange text on light backgrounds, Orchid next to orange, small orange text on Plum, Plum text on Aubergine, lots of orange. Graded uses the same plum look as Singles. Follow `claude/Website Decisions.md` in the claude.ai project.
- Mobile layouts designed, not shrunk. Keyboard + screen-reader basics: labels, `aria-label` on icon buttons, visible focus, semantic buttons/links, `aria-live` for async results.
- Catalogue state (filters/sort/page/scroll) must survive Back, Forward and reload.

**Testing (before every delivery)**
- `tsc --noEmit` (only pre-existing stub errors allowed), a bundle build, `node tests/*.test.mjs`.
- SQL: run new shopNN.sql **twice** on a local Postgres, then a transaction test that exercises the change and `rollback`s; check `anon` is denied on private tables.
- Importer changes: run `planSheet`/`itemsFromSheet` against the real workbooks (Collection Master + INVENTORY).
- Say clearly what could not be tested (e.g. pages not clicked in a browser).

**Debugging**
- Reproduce first, find the root cause, fix the cause (not the symptom), add the case to tests or to `.claude/knowledge/lessons.md`.

## 5. Skills — which one to use (details: `.claude/knowledge/skills-guide.md`)
Always on: **`systematic-debugging`** for every bug, **`verification-before-completion`** before saying "done".

| Task | Skills |
|---|---|
| Multi-step task (3+ files, SQL + UI, orders/stock/imports/security) | `noctaris-plan` first |
| Bug / failing test / odd behaviour | `systematic-debugging` → regression test (`test-driven-development`) → fix → `verification-before-completion` |
| Logic feature (shared rules, importer, cart, stock, search) | `test-driven-development` + `react-best-practices` |
| SQL / RLS / functions / indexes / slow queries | `supabase-postgres-best-practices` + `supabase` (security checklist) + `knowledge/security.md` |
| React components | `react-best-practices` (performance; client rules only) + `composition-patterns` (shared component APIs) + `knowledge/engineering.md` (architecture, where code goes) |
| UI change | `knowledge/design-standards.md` → `web-design-guidelines` + `ui-ux-pro-max` checklists on changed files |
| New approved page/component | + `frontend-design` (restraint and critique only — never new palettes/fonts) |
| UI texts / docs | `taste-copywriting` |
| Review feedback | `receiving-code-review` |
| **Not installed on purpose** | `react-native-skills`, `deploy-to-vercel`, `vercel-cli-with-tokens`, `vercel-optimize`, `react-view-transitions`, `writing-guidelines` (see skills-guide) |

Conflicts: this file > Noctaris design system > skills. Supabase-CLI migrations, git branches/PRs, subagent flows from skills are replaced by our zip + `shopNN.sql` workflow.

## 6. Map of the code
- `src/App.tsx` routes (lazy pages via `lz`), `src/lib/router.tsx` (hash router, history index, scroll restore, `canGoBack`).
- `src/lib/store.tsx` cart + wishlist (account cart is the truth when signed in; guest cart merged once).
- `src/data/shop.ts` product lists/search, `src/data/useQuery.ts`, `src/data/pokedex.ts` multilingual names.
- `src/pages/shop/*` (Singles, Listing for sealed/graded, ProductPage, Cart/OrderResult, Track), `src/pages/db/*` card database, `src/pages/binder/*`.
- `src/pages/admin/*`: Admin.tsx (start page **Today**, menu groups, AdminTable resources; events + conventions = one page; store locations removed), `inventory/` Excel import (`model.ts` pure + `data.ts` RPCs, `ChoicePanel.tsx` visual choose), `tools/` (CardFixer = one problem card at a time, Attention, Packing, OrderPicking, Featured, PokeWallet…).
- `src/lib/formula.ts` calculates formulas of script-saved Excel files (both workbooks) – tests in `tests/formula.test.mjs`.
- Account: `src/pages/Account.tsx` (tabs Orders / My things / Address / Settings), `src/components/account/OrdersList.tsx` (orders with items).
- Filters: Single cards panel is the model for every list (search → price → in stock → language → set → condition → type/grading; "under €1" at the bottom).
- `supabase/shopNN.sql` migrations (latest first is the truth for a function), `supabase/functions/*` edge functions, `sync/` card sync (GitHub Actions).
- Skill check in a real Claude Code session: `.claude/knowledge/skill-verification.md`.
- Knowledge (`.claude/knowledge/`): `lessons.md` (mistakes not to repeat — always), `excel-workbooks.md` (the two inventory workbooks), `security.md` (auth/RLS/payments/secrets checklist), `engineering.md` (React architecture, code review checklist, tests, scripts, queries, shop invariants, report format), `design-standards.md` (UI rules and AI-tells to avoid), `skills-guide.md` (skill routing and conflicts). Project decisions also in the claude.ai project docs.

## 7. Keep the knowledge current
See §0 step 6. Owner decisions (design, policies) also go into the matching knowledge file (e.g. design-standards) and the claude.ai project docs. Keep entries short.
