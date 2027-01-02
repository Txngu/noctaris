# Noctaris TCG – Production readiness audit

**Status: Phase 1 of 4 (Security) done, 28 Dec 2026; admin MFA built 29 Dec 2026.** Persistent report: continue from "Next phases".
Checked: CLAUDE.md, the knowledge files, all 38 migrations (loaded into a local Postgres 16 copy), the 3 Edge Functions, the workflows, the live site and the live database (read-only, as an anonymous visitor).
`NOCTARIS-BRAND-RULEBOOK.md` does not exist (repo, owner's PC, claude.ai project).

## Executive summary
- **Recommendation now: NOT READY FOR PRODUCTION** (real payments). Main blockers:
  - no database backups yet: Supabase Free has none (S-3);
  - no admin MFA (S-8);
  - no account deletion (R-3);
  - legal pages need the business details (L-1).
- **Strong already:**
  - Every table has row security; visitors who aren't signed in got no private data in the live tests.
  - All admin functions check `is_admin()` themselves, and visitors who aren't signed in can't run them.
  - The browser can't change prices: checkout recalculates price, stock, shipping and discount on the server.
  - The Stripe webhook checks the signature and its time (max 5 min), plus amount, currency and session. Marking an order paid only works once, and stock is held with row locks.
  - No secret keys in the repo, the live JavaScript or source maps (none are published).
- **Fixed in this phase:**
  - Paid orders with too little stock are now flagged for review (R-1).
  - A customer can only have one open payment page (R-1).
  - Old market prices are no longer public (S-2).
  - Public forms have flood protection (S-4).
  - Upload limits (S-5), CSV formula injection (S-6), generic checkout errors (S-7).
  - Nightly encrypted backup workflow, waiting for the owner's secrets (S-3).

## Issues

| ID | Area | Severity | Issue | Evidence | Status |
|---|---|---|---|---|---|
| R-1 | Reliability/payment | **P1** | The same customer in 2 tabs (or double click) got 2 payable Stripe pages for a 1-copy card; both paid → stock clamped to 0, no warning | Reproduced locally: 2 holds ok, 2 paid orders, stock 0, no flag | Fixed: `create-checkout` closes the customer's older Stripe pages first; `order_paid` (shop39) flags `needs_review` + note; admin orders show "check: stock". Verified locally (flag); checkout change NOT TESTED live |
| S-1 | Security | Info | RLS on all 70 public tables; 2 tables with RLS but no policy (`stock_holds`, `as_set_names_en`) = closed to clients (correct) | local catalog queries | Verified |
| S-2 | Security/business rule | **P2** | 187,513 market-price rows (`tcg_prices`) + history readable by anyone via the API (rule: never use API pricing data). Not shown on the site (PriceTag unused) | live anon request: 206, 187,513 rows | Fixed (shop39): admin-only policy, public card view still works (verified locally). Deleting the data = owner decision (shop16 was meant to empty it) |
| S-3 | Security/recovery | **P0** | Supabase Free: no automatic backups (official pricing page). No export existed | supabase.com/pricing | Workflow written (`db-backup.yml`, encrypted, 30 days) – **needs owner: 2 secrets**. Dump→encrypt→restore verified locally. Storage FILES not covered |
| S-4 | Security/abuse | P2 | Contact form and event sign-up: unlimited anonymous inserts (support tickets already limited) | policies `with check true`, no trigger | Fixed (shop39): 5 per e-mail/hour, 200/hour in total. Verified locally (6th refused) |
| S-5 | Security/uploads | P3 | Picture buckets had no size/type limit (uploads are admin-only, photos are re-encoded to WebP) | bucket config | Fixed (shop39, if the columns exist): 10 MB, webp/jpeg/png/avif, no SVG. NOT TESTED live |
| S-6 | Security | P3 | CSV exports (sales, PokéWallet sets) could carry Excel formulas from names (`=…`) | code | Fixed: `src/lib/csv.ts` + `tests/csv.test.mjs` (pass) |
| S-7 | Security | P3 | Checkout returned raw database/Stripe error texts to the browser | code | Fixed: generic `checkout_failed`, details in the function log |
| S-8 | Security/auth | **P1** | No MFA for admins; `is_admin()` = profile flag only | code | Built 29 Dec (owner: use Supabase's own MFA): shop40.sql + Admin → 2-step login (TOTP via Supabase Auth). Required-switch OFF until the owner turns it on; DB refuses to turn it on without a code-confirmed session. Verified locally (off/on × aal1/aal2, customer never admin). NOT TESTED live |
| S-9 | Security/auth | P2 | Auth rate limits (sign-in, sign-up, reset, e-mails) are Supabase settings – not visible from here; custom SMTP still not set (earlier finding) | – | Owner check in Supabase → Auth → Rate limits / SMTP |
| S-10 | Security | P3 | Discount codes and order tracking can be guessed without limits (exact match needed; tracking needs number + e-mail) | function code | Open (low risk) |
| S-11 | Security | Info | `product_sales()` shows sales count per product publicly (used for bestsellers) | function | Owner decision |
| S-12 | Security | Info | GitHub Pages can't send security headers (CSP, HSTS is on by GitHub); planned Cloudflare can | – | Later |
| R-2 | Reliability | P2 | A late async payment after the stock hold ended could oversell | logic | Covered by R-1 flag (order stays paid, flagged for refund) |
| R-3 | Privacy | **P1** | No account deletion | code | **On hold** – owner is asking a lawyer about retention (29 Dec) |
| P-1 | Performance | P3 | Main JS 964 KB (uncompressed) on the live home page | live measurement | Later phase (measure LCP first) |

Severity count: P0 1 · P1 3 · P2 5 · P3 5 · Info 3.


## Recheck 29 Dec 2026 (live, anonymous visitor, read-only)
- shop39 and shop40 are live: `orders.needs_review` exists, **admin 2-step login is required (switched on)** → S-8 done.
- Private tables (orders, order items, profiles, binders, contact messages, sign-ups, tickets, private product data, stock holds): 0 rows or 401. Product PATCH refused (401). `is_admin()` = false for visitors; admin functions not reachable.
- Live JavaScript: no secret keys; no source maps (404). Repo copy: no secret keys.
- **New finding S-13 (P2):** `tcg_prices` (admin-only) made the database time out for a visitor (HTTP 500 after checking `is_admin()` on 187,513 rows). No data leaked, but one request = heavy database work. **Fixed in shop41.sql:** all admin checks in row policies now run once per query (`(select is_admin())`), same rules. Verified locally: policy list unchanged, visitor/admin/MFA behaviour unchanged, visitor price count 0 instantly.
- Still open: **S-3 backups** – `db-backup.yml` is not on GitHub yet (workflows there: card-sync, deploy, pokewallet ×2, restock-mail). S-9 Supabase Auth rate limits + SMTP: owner check. R-3, L-1 on hold.
- New: launch countdown (shop41) – checkout refused on the server while closed (except admins); visitors can't change the setting (verified locally).

## Approvals / decisions needed
1. **Backups (S-3):**
   - Add the 2 GitHub secrets: `SUPABASE_DB_URL`, `BACKUP_PASSPHRASE`.
   - Upload `.github/workflows/db-backup.yml` on GitHub directly, because the zip upload skips `.github`.
   - Or decide on Supabase Pro ($25/month, 7 days of daily backups).
2. **Admin MFA (S-8) – built, owner rollout:**
   1. Admins set up an authenticator app (TOTP, built into Supabase, free) on a new Account → Security screen.
   2. Check that every admin has done it.
   3. Then switch on "MFA required": `is_admin()` only returns true at the higher sign-in level (aal2), so it can't be bypassed by calling the database directly.
   4. Recovery: a second factor per admin, plus the owner's Supabase dashboard as last resort.
3. **Account deletion (R-3) – on hold (lawyer), proposed rule:**
   - Delete: binders, collection, wishlist, cart, saved addresses, profile and login.
   - Keep orders/invoices for the legal retention period, unlinked from the account.
   - Anonymise review author names.
   - The retention period needs your accountant or lawyer (Luxembourg accounting rules).
4. **Market prices (S-2):** delete the old `tcg_prices` rows (they're already hidden)?
5. **Business details (L-1):** needed for the legal pages: legal name, address, RCS number, VAT number, business permit, contact. **On hold** – owner doesn't have them yet; ask again later.

## Next phases (not done yet)
- **Phase 2, reliability:**
  - Password reset end-to-end (needs SMTP).
  - Order recovery states.
  - Account deletion (after approval).
  - Special characters / e-mail tests.
  - Error logging.
- **Phase 3, performance:**
  - Index and query plans on real data size.
  - Bundle and LCP measurements.
  - Image caching.
  - Analytics & System Health admin page (the large spec part 30A–30Y; must use only real data, no paid services).
- **Phase 4, legal & accessibility:**
  - Privacy policy, terms, returns (drafts with placeholders, legal review).
  - Cookie audit (the site uses only necessary storage so far).
  - Image licences.
  - WCAG 2.2 AA checks.
  - Keyboard alternative for binder drag-and-drop.

## Not tested (and why)
- **Logged-in checks** (customer A vs customer B, admin, expired sessions): no test accounts or passwords here. The policies were checked locally and, as an anonymous visitor, on the live database.
- **Live Stripe flow:** Stripe is in test mode, and I made no test payment.
- **Load tests:** none run against production (not allowed).
- **Live run of shop39 and the changed checkout function:** this needs the owner.

## Files in this phase
- `supabase/shop39.sql`
- `supabase/functions/create-checkout/index.ts`
- `.github/workflows/db-backup.yml`
- `.claude/knowledge/backup-restore.md`
- `src/lib/csv.ts`
- `tests/csv.test.mjs`
- `src/pages/admin/inventory/InventoryDashboard.tsx`
- `src/pages/admin/tools/PokeWallet.tsx`
- `src/pages/admin/Admin.tsx`
- this report
