-- ════════════════════════════════════════════════════════════════
-- shop46.sql – Sell & Trade (owner, 2 Jan 2027)
--
-- Customers list cards they want to sell for cash or trade for Noctaris store credit.
-- Owner decisions (2 Jan 2027):
--   • An account is needed to SEND a request (anyone may use the calculator).
--   • Price rule for customers: cheapest Cardmarket listing from sellers in Benelux, France or Germany
--     (only default text – the admin can change it).
--   • Store credit: when a credit offer is accepted the credit goes into the account LOCKED;
--     it is UNLOCKED only when an admin has received and checked the cards.
--   • Cash: switched OFF by default; no transfers. Admin only records "paid in person".
--   • No payout percentage is invented: both start empty; the feature can't be switched on without them.
--
-- Safety:
--   • All money maths happen HERE (trade_payout). The browser total is never trusted.
--   • Customers can only read their own data, and can't update anything directly – only through
--     the functions below, which check status, owner and the settings.
--   • The original submission is never overwritten (admin corrections go into a_* columns,
--     every offer is a new version in trade_offers, every step is in trade_events).
--   • Credit = append-only ledger with a unique reference per event → no double credit.
-- Non-destructive and idempotent: safe to run twice.
-- ════════════════════════════════════════════════════════════════

-- ─── Money rule (same as src/shared/tradeMath.mjs) ───────────────
-- amount = market × percent, rounded half up to the cent. Percent has at most 2 decimals.
create or replace function public.trade_payout(p_market_cents bigint, p_pct numeric)
returns bigint language sql immutable set search_path = public as $$
  select case when p_market_cents is null or p_pct is null then null
              else round(p_market_cents::numeric * round(p_pct, 2) / 100)::bigint end;
$$;

-- ─── Settings (one row) ───────────────────────────────────────────
create table if not exists public.trade_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,          -- whole feature
  paused boolean not null default false,           -- no new requests, everything else works
  cash_enabled boolean not null default false,     -- owner: off until decided
  credit_enabled boolean not null default true,
  cash_pct numeric(5,2) check (cash_pct is null or (cash_pct > 0 and cash_pct <= 100)),
  credit_pct numeric(5,2) check (credit_pct is null or (credit_pct > 0 and credit_pct <= 100)),
  unavailable_msg text not null default '' check (length(unavailable_msg) <= 1000),
  intro_md text not null default '' check (length(intro_md) <= 8000),
  instructions_title text not null default '' check (length(instructions_title) <= 200),
  instructions_md text not null default '' check (length(instructions_md) <= 30000),
  faq jsonb not null default '[]'::jsonb check (jsonb_typeof(faq) = 'array' and length(faq::text) <= 30000),
  confirm_md text not null default '' check (length(confirm_md) <= 4000),
  contact_md text not null default '' check (length(contact_md) <= 4000),
  games text[] not null default array['pokemon','onepiece','yugioh','magic','riftbound'],
  conditions text[] not null default array['MT','NM','EX','GD','LP','PL','PO'],
  -- Optional limits: NULL = no limit (owner has not decided any).
  min_card_cents int check (min_card_cents is null or min_card_cents >= 0),
  min_total_cents int check (min_total_cents is null or min_total_cents >= 0),
  max_total_cents int check (max_total_cents is null or max_total_cents > 0),
  max_items int check (max_items is null or max_items between 1 and 500),
  offer_valid_days int check (offer_valid_days is null or offer_valid_days between 1 and 365),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.trade_settings (id, instructions_title, instructions_md)
values (1, 'How to find the price of your card',
'Use **Cardmarket** (cardmarket.com) and enter the **cheapest offer** that matches your card exactly.

1. Search for your exact card on Cardmarket.
2. Pick the right **expansion** and check the **collector number**.
3. Choose the **language** of your physical card.
4. Choose the **condition** of your card.
5. Choose the right **variant** (e.g. Holo, Reverse Holo).
6. Filter the **seller location**: only **Belgium, Netherlands, Luxembourg, France and Germany**.
7. Take the **cheapest** offer and enter that price per card in the calculator.

> The price you enter gives an estimate only. Noctaris checks every price and every card before the final offer.')
on conflict (id) do nothing;

alter table public.trade_settings enable row level security;
drop policy if exists "trade settings readable" on public.trade_settings;
create policy "trade settings readable" on public.trade_settings for select using (true);
revoke all on public.trade_settings from anon, authenticated;
grant select on public.trade_settings to anon, authenticated;

create table if not exists public.trade_settings_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  by uuid,
  before jsonb,
  after jsonb
);
alter table public.trade_settings_log enable row level security;
drop policy if exists "trade settings log admin" on public.trade_settings_log;
create policy "trade settings log admin" on public.trade_settings_log for select using (public.is_admin());
revoke all on public.trade_settings_log from anon, authenticated;
grant select on public.trade_settings_log to authenticated;

-- ─── Requests ─────────────────────────────────────────────────────
create sequence if not exists public.trade_ref_seq;

create table if not exists public.trade_requests (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  user_id uuid references auth.users on delete set null,   -- records are kept after account deletion
  submit_key uuid not null,
  status text not null default 'submitted' check (status in
    ('submitted','reviewing','offer_sent','accepted','declined','received','completed','rejected','cancelled')),
  payout_method text not null check (payout_method in ('cash','credit')),
  cash_pct numeric(5,2),          -- percentages that applied when it was sent (kept forever)
  credit_pct numeric(5,2),
  est_market_cents bigint not null,
  est_cash_cents bigint,
  est_credit_cents bigint,
  item_count int not null,
  card_count int not null,
  contact jsonb not null default '{}'::jsonb,
  customer_note text check (customer_note is null or length(customer_note) <= 2000),
  admin_note text check (admin_note is null or length(admin_note) <= 4000),   -- internal, never shown to the customer
  offer_version int not null default 0,
  locked_cents bigint not null default 0,      -- credit currently locked for this trade
  paid_at timestamptz,
  paid_by uuid,
  paid_ref text,
  paid_note text,
  completed_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, submit_key)
);
create index if not exists trade_requests_user on public.trade_requests (user_id, created_at desc);
create index if not exists trade_requests_status on public.trade_requests (status, created_at desc);

create table if not exists public.trade_items (
  id bigserial primary key,
  request_id uuid not null references public.trade_requests on delete cascade,
  pos int not null,
  card_id bigint references public.tcg_cards(id) on delete set null,
  game text not null,
  name text not null check (length(name) between 1 and 200),
  set_name text check (set_name is null or length(set_name) <= 200),
  set_code text check (set_code is null or length(set_code) <= 40),
  number text check (number is null or length(number) <= 40),
  image text check (image is null or length(image) <= 500),
  lang text not null check (length(lang) between 1 and 10),
  condition text not null,
  variant text not null default '' check (length(variant) <= 60),
  qty int not null check (qty between 1 and 999),
  price_cents int not null check (price_cents between 0 and 10000000),
  cm_url text check (cm_url is null or length(cm_url) <= 500),
  note text check (note is null or length(note) <= 1000),
  photos text[] not null default '{}',
  -- Admin check (NULL = customer value stands)
  a_lang text, a_condition text, a_variant text,
  a_qty int check (a_qty is null or a_qty between 0 and 999),
  a_price_cents int check (a_price_cents is null or a_price_cents between 0 and 10000000),
  accepted boolean,                          -- null = not decided, false = rejected
  reason text check (reason is null or length(reason) <= 1000),        -- shown to the customer
  a_note text check (a_note is null or length(a_note) <= 1000),        -- internal
  unique (request_id, pos)
);
create index if not exists trade_items_request on public.trade_items (request_id, pos);

create table if not exists public.trade_offers (
  id bigserial primary key,
  request_id uuid not null references public.trade_requests on delete cascade,
  version int not null,
  method text not null check (method in ('cash','credit')),
  market_cents bigint not null,
  pct numeric(5,2) not null,
  amount_cents bigint not null,
  items jsonb not null,            -- snapshot of every card with the verified values
  comment text,
  valid_until timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid,
  decision text check (decision in ('accepted','declined')),
  decided_at timestamptz,
  unique (request_id, version)
);

create table if not exists public.trade_events (
  id bigserial primary key,
  request_id uuid not null references public.trade_requests on delete cascade,
  at timestamptz not null default now(),
  actor uuid,
  role text not null check (role in ('customer','admin','system')),
  action text not null,
  visible boolean not null default true,     -- false = admin-only entry
  detail jsonb not null default '{}'::jsonb
);
create index if not exists trade_events_request on public.trade_events (request_id, id);

-- Saved lists (drafts) in the account
create table if not exists public.trade_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null default '' check (length(name) <= 80),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and length(items::text) <= 400000),
  updated_at timestamptz not null default now()
);
create index if not exists trade_drafts_user on public.trade_drafts (user_id, updated_at desc);

-- ─── Store credit ledger (append-only) ────────────────────────────
create table if not exists public.store_credit_ledger (
  id bigserial primary key,
  user_id uuid references auth.users on delete set null,
  at timestamptz not null default now(),
  locked_delta bigint not null default 0,
  available_delta bigint not null default 0,
  kind text not null check (kind in ('trade_lock','trade_release','trade_unlock','adjust')),
  request_id uuid references public.trade_requests on delete set null,
  ref text not null unique,                 -- one ledger entry per event → no double credit
  note text,
  by uuid
);
create index if not exists store_credit_user on public.store_credit_ledger (user_id, id);

-- ─── RLS: customers read only their own rows, nobody writes directly ─
alter table public.trade_requests enable row level security;
alter table public.trade_items enable row level security;
alter table public.trade_offers enable row level security;
alter table public.trade_events enable row level security;
alter table public.trade_drafts enable row level security;
alter table public.store_credit_ledger enable row level security;

drop policy if exists "trade requests own or admin" on public.trade_requests;
create policy "trade requests own or admin" on public.trade_requests for select
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "trade items own or admin" on public.trade_items;
create policy "trade items own or admin" on public.trade_items for select
  using (exists (select 1 from public.trade_requests r where r.id = request_id and (r.user_id = auth.uid() or public.is_admin())));
drop policy if exists "trade offers own or admin" on public.trade_offers;
create policy "trade offers own or admin" on public.trade_offers for select
  using (exists (select 1 from public.trade_requests r where r.id = request_id and (r.user_id = auth.uid() or public.is_admin())));
drop policy if exists "trade events own or admin" on public.trade_events;
create policy "trade events own or admin" on public.trade_events for select
  using (public.is_admin() or (visible and exists (select 1 from public.trade_requests r where r.id = request_id and r.user_id = auth.uid())));
drop policy if exists "trade drafts own" on public.trade_drafts;
create policy "trade drafts own" on public.trade_drafts for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "store credit own or admin" on public.store_credit_ledger;
create policy "store credit own or admin" on public.store_credit_ledger for select
  using (user_id = auth.uid() or public.is_admin());

revoke all on public.trade_requests, public.trade_items, public.trade_offers, public.trade_events,
  public.trade_drafts, public.store_credit_ledger from anon, authenticated;
revoke all on sequence public.trade_ref_seq from anon, authenticated;
-- Column grants: internal admin notes are not readable by customers (admins use trade_admin_get).
grant select (id, ref, user_id, status, payout_method, cash_pct, credit_pct, est_market_cents, est_cash_cents, est_credit_cents,
  item_count, card_count, contact, customer_note, offer_version, locked_cents, paid_at, completed_at, closed_at, created_at, updated_at)
  on public.trade_requests to authenticated;
grant select (id, request_id, pos, card_id, game, name, set_name, set_code, number, image, lang, condition, variant, qty, price_cents,
  cm_url, note, photos, a_lang, a_condition, a_variant, a_qty, a_price_cents, accepted, reason)
  on public.trade_items to authenticated;
grant select (id, request_id, version, method, market_cents, pct, amount_cents, items, comment, valid_until, created_at, decision, decided_at)
  on public.trade_offers to authenticated;
grant select (id, request_id, at, role, action, visible, detail) on public.trade_events to authenticated;
grant select, insert, update, delete on public.trade_drafts to authenticated;
grant select (id, user_id, at, locked_delta, available_delta, kind, request_id, note) on public.store_credit_ledger to authenticated;

-- Max 10 saved lists per account
create or replace function public.trade_drafts_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from trade_drafts where user_id = new.user_id) >= 10 then
    raise exception 'trade_draft_limit' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trade_drafts_limit on public.trade_drafts;
create trigger trade_drafts_limit before insert on public.trade_drafts for each row execute function public.trade_drafts_limit();

-- ─── Helpers ──────────────────────────────────────────────────────
create or replace function public.trade_event(p_req uuid, p_role text, p_action text, p_detail jsonb default '{}'::jsonb, p_visible boolean default true)
returns void language sql security definer set search_path = public as $$
  insert into trade_events (request_id, actor, role, action, visible, detail)
  values (p_req, auth.uid(), p_role, p_action, p_visible, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function public.trade_event(uuid, text, text, jsonb, boolean) from public, anon, authenticated;

create or replace function public.trade_url_ok(p text, p_cardmarket boolean) returns boolean
language sql immutable set search_path = public as $$
  select p is null or p = '' or (
    p ~* '^https://[a-z0-9.-]+(:[0-9]+)?(/[^\s<>"]*)?$'
    and (not p_cardmarket or p ~* '^https://([a-z0-9-]+\.)*cardmarket\.com(/|$)'));
$$;

-- Credit balance of the signed-in customer (or any customer for admins)
create or replace function public.store_credit_balance(p_user uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := coalesce(p_user, auth.uid());
begin
  if v_user is null then return jsonb_build_object('available_cents', 0, 'locked_cents', 0); end if;
  if v_user <> auth.uid() and not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select jsonb_build_object('available_cents', coalesce(sum(available_delta), 0), 'locked_cents', coalesce(sum(locked_delta), 0))
          from store_credit_ledger where user_id = v_user);
end $$;
revoke all on function public.store_credit_balance(uuid) from public, anon;
grant execute on function public.store_credit_balance(uuid) to authenticated;

-- Lock / release credit for a trade (inside the calling transaction). Ref makes each step happen once.
create or replace function public.trade_credit_set_lock(p_req uuid, p_cents bigint, p_ref text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare r trade_requests; v_delta bigint;
begin
  select * into r from trade_requests where id = p_req for update;
  v_delta := p_cents - r.locked_cents;
  if v_delta = 0 then return; end if;
  insert into store_credit_ledger (user_id, locked_delta, kind, request_id, ref, note, by)
  values (r.user_id, v_delta, case when v_delta > 0 then 'trade_lock' else 'trade_release' end, p_req, p_ref, p_note, auth.uid())
  on conflict (ref) do nothing;
  if found then update trade_requests set locked_cents = p_cents where id = p_req; end if;
end $$;
revoke all on function public.trade_credit_set_lock(uuid, bigint, text, text) from public, anon, authenticated;

-- ─── Customer: send a request ─────────────────────────────────────
-- p = { submit_key, method, note, items: [{card_id, game, name, set_name, set_code, number, image, lang, condition, variant, qty, price_cents, cm_url, note, photos}] }
create or replace function public.trade_submit(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s trade_settings; v_uid uuid := auth.uid(); v_key uuid; v_method text := p ->> 'method';
  v_items jsonb := p -> 'items'; v_id uuid; v_ref text; v_market bigint := 0; v_cards int := 0; v_n int;
  it jsonb; v_pos int := 0; v_price int; v_qty int; v_lang text; v_cond text; v_url text; v_photos text[]; v_prof profiles; v_email text;
  v_pct numeric;
begin
  if v_uid is null then raise exception 'trade_login' using errcode = 'P0001'; end if;
  select * into s from trade_settings where id = 1;
  if not s.enabled or s.paused then raise exception 'trade_closed' using errcode = 'P0001'; end if;
  if v_method not in ('cash','credit') then raise exception 'trade_method' using errcode = 'P0001'; end if;
  if (v_method = 'cash' and (not s.cash_enabled or s.cash_pct is null))
     or (v_method = 'credit' and (not s.credit_enabled or s.credit_pct is null)) then
    raise exception 'trade_method' using errcode = 'P0001';
  end if;
  begin v_key := (p ->> 'submit_key')::uuid; exception when others then v_key := null; end;
  if v_key is null then raise exception 'trade_bad' using errcode = 'P0001', hint = 'submit_key'; end if;
  -- Same click sent twice (double click, network retry) → the first request is returned, nothing new is made.
  select id, ref into v_id, v_ref from trade_requests where user_id = v_uid and submit_key = v_key;
  if v_id is not null then return jsonb_build_object('id', v_id, 'ref', v_ref, 'again', true); end if;

  if jsonb_typeof(v_items) <> 'array' then raise exception 'trade_bad' using errcode = 'P0001', hint = 'items'; end if;
  v_n := jsonb_array_length(v_items);
  if v_n = 0 then raise exception 'trade_empty' using errcode = 'P0001'; end if;
  if v_n > coalesce(s.max_items, 500) then raise exception 'trade_too_many' using errcode = 'P0001'; end if;

  select * into v_prof from profiles where id = v_uid;
  select email into v_email from auth.users where id = v_uid;
  v_id := gen_random_uuid();
  v_ref := 'TR-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('trade_ref_seq')::text, 5, '0');
  v_pct := case when v_method = 'cash' then s.cash_pct else s.credit_pct end;
  insert into trade_requests (id, ref, user_id, submit_key, payout_method, cash_pct, credit_pct, est_market_cents, item_count, card_count, contact, customer_note)
  values (v_id, v_ref, v_uid, v_key, v_method,
    case when s.cash_enabled then s.cash_pct end, case when s.credit_enabled then s.credit_pct end,
    0, v_n, 0,
    jsonb_build_object('name', nullif(trim(concat_ws(' ', v_prof.first_name, v_prof.last_name)), ''), 'full_name', v_prof.full_name,
                       'email', v_email, 'phone', v_prof.phone),
    nullif(left(trim(coalesce(p ->> 'note', '')), 2000), ''));

  for it in select * from jsonb_array_elements(v_items) loop
    v_pos := v_pos + 1;
    begin
      v_price := (it ->> 'price_cents')::int;
      v_qty := (it ->> 'qty')::int;
    exception when others then raise exception 'trade_bad' using errcode = 'P0001', hint = 'item ' || v_pos; end;
    if v_price is null or v_price < 0 or v_price > 10000000 or v_qty is null or v_qty < 1 or v_qty > 999 then
      raise exception 'trade_bad' using errcode = 'P0001', hint = 'item ' || v_pos;
    end if;
    if s.min_card_cents is not null and v_price < s.min_card_cents then raise exception 'trade_min_card' using errcode = 'P0001', hint = 'item ' || v_pos; end if;
    if not ((it ->> 'game') = any(s.games)) then raise exception 'trade_game' using errcode = 'P0001', hint = 'item ' || v_pos; end if;
    v_cond := it ->> 'condition';
    if not (v_cond = any(s.conditions)) then raise exception 'trade_condition' using errcode = 'P0001', hint = 'item ' || v_pos; end if;
    v_lang := lower(left(trim(coalesce(it ->> 'lang', '')), 10));
    if v_lang !~ '^[a-z]{2,3}(-[a-z]{2,4})?$' then raise exception 'trade_bad' using errcode = 'P0001', hint = 'lang ' || v_pos; end if;
    v_url := nullif(trim(coalesce(it ->> 'cm_url', '')), '');
    if not trade_url_ok(v_url, true) then raise exception 'trade_link' using errcode = 'P0001', hint = 'item ' || v_pos; end if;
    -- Photos: only files the customer uploaded into their own folder of this request.
    select coalesce(array_agg(x), '{}') into v_photos from jsonb_array_elements_text(coalesce(it -> 'photos', '[]'::jsonb)) x;
    if cardinality(v_photos) > 4 or exists (select 1 from unnest(v_photos) x where x !~ ('^' || v_uid::text || '/' || v_key::text || '/[A-Za-z0-9._-]{1,80}$')) then
      raise exception 'trade_photo' using errcode = 'P0001', hint = 'item ' || v_pos;
    end if;
    insert into trade_items (request_id, pos, card_id, game, name, set_name, set_code, number, image, lang, condition, variant, qty, price_cents, cm_url, note, photos)
    values (v_id, v_pos,
      case when (it ->> 'card_id') ~ '^\d{1,18}$' and exists (select 1 from tcg_cards c where c.id = (it ->> 'card_id')::bigint) then (it ->> 'card_id')::bigint end,
      it ->> 'game', left(trim(coalesce(it ->> 'name', '')), 200), nullif(left(trim(coalesce(it ->> 'set_name', '')), 200), ''),
      nullif(left(trim(coalesce(it ->> 'set_code', '')), 40), ''), nullif(left(trim(coalesce(it ->> 'number', '')), 40), ''),
      case when (it ->> 'image') ~ '^https://' then left(it ->> 'image', 500) end,
      v_lang, v_cond, left(trim(coalesce(it ->> 'variant', '')), 60), v_qty, v_price, v_url,
      nullif(left(trim(coalesce(it ->> 'note', '')), 1000), ''), v_photos);
    v_market := v_market + v_price::bigint * v_qty;
    v_cards := v_cards + v_qty;
  end loop;

  if s.min_total_cents is not null and v_market < s.min_total_cents then raise exception 'trade_min_total' using errcode = 'P0001'; end if;
  if s.max_total_cents is not null and v_market > s.max_total_cents then raise exception 'trade_max_total' using errcode = 'P0001'; end if;

  update trade_requests set est_market_cents = v_market, card_count = v_cards,
    est_cash_cents = trade_payout(v_market, cash_pct), est_credit_cents = trade_payout(v_market, credit_pct)
  where id = v_id;
  perform trade_event(v_id, 'customer', 'submitted', jsonb_build_object('market_cents', v_market, 'method', v_method, 'pct', v_pct));
  return jsonb_build_object('id', v_id, 'ref', v_ref, 'again', false);
end $$;
revoke all on function public.trade_submit(jsonb) from public, anon;
grant execute on function public.trade_submit(jsonb) to authenticated;

-- ─── Customer: accept / decline the latest offer ──────────────────
create or replace function public.trade_decide(p_id uuid, p_version int, p_accept boolean)
returns text language plpgsql security definer set search_path = public as $$
declare r trade_requests; o trade_offers;
begin
  select * into r from trade_requests where id = p_id for update;
  if r.id is null or r.user_id is distinct from auth.uid() then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status <> 'offer_sent' then raise exception 'trade_state' using errcode = 'P0001'; end if;
  select * into o from trade_offers where request_id = p_id and version = r.offer_version;
  if o.id is null or p_version is distinct from r.offer_version then raise exception 'trade_old_offer' using errcode = 'P0001'; end if;
  if o.valid_until is not null and o.valid_until < now() then raise exception 'trade_expired' using errcode = 'P0001'; end if;
  update trade_offers set decision = case when p_accept then 'accepted' else 'declined' end, decided_at = now() where id = o.id;
  if p_accept then
    update trade_requests set status = 'accepted', updated_at = now() where id = p_id;
    if o.method = 'credit' then
      perform trade_credit_set_lock(p_id, o.amount_cents, 'trade:' || p_id || ':v' || o.version || ':lock', 'Offer ' || r.ref || ' v' || o.version || ' accepted');
    end if;
  else
    update trade_requests set status = 'declined', closed_at = now(), updated_at = now() where id = p_id;
    perform trade_credit_set_lock(p_id, 0, 'trade:' || p_id || ':v' || o.version || ':release', 'Offer declined');
  end if;
  perform trade_event(p_id, 'customer', case when p_accept then 'offer_accepted' else 'offer_declined' end, jsonb_build_object('version', o.version, 'amount_cents', o.amount_cents));
  return case when p_accept then 'accepted' else 'declined' end;
end $$;
revoke all on function public.trade_decide(uuid, int, boolean) from public, anon;
grant execute on function public.trade_decide(uuid, int, boolean) to authenticated;

-- ─── Customer: cancel before the cards were received ──────────────
create or replace function public.trade_cancel(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r trade_requests;
begin
  select * into r from trade_requests where id = p_id for update;
  if r.id is null or r.user_id is distinct from auth.uid() then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status not in ('submitted','reviewing','offer_sent','accepted') then raise exception 'trade_state' using errcode = 'P0001'; end if;
  update trade_requests set status = 'cancelled', closed_at = now(), updated_at = now() where id = p_id;
  perform trade_credit_set_lock(p_id, 0, 'trade:' || p_id || ':cancel', 'Cancelled by customer');
  perform trade_event(p_id, 'customer', 'cancelled');
end $$;
revoke all on function public.trade_cancel(uuid) from public, anon;
grant execute on function public.trade_cancel(uuid) to authenticated;

-- ─── Admin ────────────────────────────────────────────────────────
create or replace function public.trade_settings_save(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_old trade_settings; v_new trade_settings; v_games text[]; v_conds text[];
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_old from trade_settings where id = 1 for update;
  v_new := jsonb_populate_record(v_old, p - 'id' - 'updated_at' - 'updated_by');
  -- Only known games / conditions
  select coalesce(array_agg(g), '{}') into v_games from unnest(v_new.games) g where g in ('pokemon','onepiece','yugioh','magic','riftbound');
  select coalesce(array_agg(c), '{}') into v_conds from unnest(v_new.conditions) c where c in ('MT','NM','EX','GD','LP','PL','PO');
  if cardinality(v_games) = 0 or cardinality(v_conds) = 0 then raise exception 'trade_settings' using errcode = 'P0001', hint = 'Pick at least one game and one condition.'; end if;
  if v_new.enabled and not ((v_new.cash_enabled and v_new.cash_pct is not null) or (v_new.credit_enabled and v_new.credit_pct is not null)) then
    raise exception 'trade_settings' using errcode = 'P0001', hint = 'Switch on cash or credit and set its percentage first.';
  end if;
  if (v_new.cash_enabled and v_new.cash_pct is null) or (v_new.credit_enabled and v_new.credit_pct is null) then
    raise exception 'trade_settings' using errcode = 'P0001', hint = 'A payout that is on needs a percentage.';
  end if;
  if jsonb_typeof(v_new.faq) <> 'array' or exists (select 1 from jsonb_array_elements(v_new.faq) f
      where jsonb_typeof(f) <> 'object' or length(coalesce(f ->> 'q', '')) not between 1 and 300 or length(coalesce(f ->> 'a', '')) > 4000) then
    raise exception 'trade_settings' using errcode = 'P0001', hint = 'Each question needs a text (max 300) and an answer (max 4000).';
  end if;
  if v_new.min_total_cents is not null and v_new.max_total_cents is not null and v_new.min_total_cents > v_new.max_total_cents then
    raise exception 'trade_settings' using errcode = 'P0001', hint = 'Minimum total is above the maximum.';
  end if;
  update trade_settings set
    enabled = v_new.enabled, paused = v_new.paused, cash_enabled = v_new.cash_enabled, credit_enabled = v_new.credit_enabled,
    cash_pct = round(v_new.cash_pct, 2), credit_pct = round(v_new.credit_pct, 2),
    unavailable_msg = v_new.unavailable_msg, intro_md = v_new.intro_md, instructions_title = v_new.instructions_title,
    instructions_md = v_new.instructions_md, faq = v_new.faq, confirm_md = v_new.confirm_md, contact_md = v_new.contact_md,
    games = v_games, conditions = v_conds,
    min_card_cents = v_new.min_card_cents, min_total_cents = v_new.min_total_cents, max_total_cents = v_new.max_total_cents,
    max_items = v_new.max_items, offer_valid_days = v_new.offer_valid_days,
    updated_at = now(), updated_by = auth.uid()
  where id = 1;
  insert into trade_settings_log (by, before, after)
  select auth.uid(), to_jsonb(v_old), to_jsonb(t) from trade_settings t where id = 1;
end $$;
revoke all on function public.trade_settings_save(jsonb) from public, anon;
grant execute on function public.trade_settings_save(jsonb) to authenticated;

-- List for the admin page (with internal note and customer e-mail)
create or replace function public.trade_admin_list(p_status text default null, p_q text default null, p_limit int default 200)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select to_jsonb(r) || jsonb_build_object(
      'offer', (select to_jsonb(o) - 'items' from trade_offers o where o.request_id = r.id and o.version = r.offer_version),
      'games', (select coalesce(jsonb_agg(distinct i.game), '[]'::jsonb) from trade_items i where i.request_id = r.id))
  from trade_requests r
  where (p_status is null or p_status = '' or r.status = p_status
         or (p_status = 'open' and r.status in ('submitted','reviewing','offer_sent','accepted','received')))
    and (p_q is null or p_q = '' or r.ref ilike '%' || p_q || '%' or r.contact::text ilike '%' || p_q || '%'
         or exists (select 1 from trade_items i where i.request_id = r.id and i.name ilike '%' || p_q || '%'))
  order by r.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;
revoke all on function public.trade_admin_list(text, text, int) from public, anon;
grant execute on function public.trade_admin_list(text, text, int) to authenticated;

create or replace function public.trade_admin_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return (select to_jsonb(r) || jsonb_build_object(
      'items', (select coalesce(jsonb_agg(to_jsonb(i) order by i.pos), '[]'::jsonb) from trade_items i where i.request_id = r.id),
      'offers', (select coalesce(jsonb_agg(to_jsonb(o) order by o.version), '[]'::jsonb) from trade_offers o where o.request_id = r.id),
      'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]'::jsonb) from trade_events e where e.request_id = r.id),
      'credit', case when r.user_id is not null then store_credit_balance(r.user_id) end)
    from trade_requests r where r.id = p_id);
end $$;
revoke all on function public.trade_admin_get(uuid) from public, anon;
grant execute on function public.trade_admin_get(uuid) to authenticated;

-- Correct one card. p = { a_lang, a_condition, a_variant, a_qty, a_price_cents, accepted, reason, a_note } (absent keys stay)
create or replace function public.trade_admin_item(p_item bigint, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare i trade_items; r trade_requests; n trade_items;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into i from trade_items where id = p_item for update;
  if i.id is null then raise exception 'trade_bad' using errcode = 'P0001'; end if;
  select * into r from trade_requests where id = i.request_id for update;
  if r.status in ('completed','rejected','cancelled','declined') then raise exception 'trade_state' using errcode = 'P0001'; end if;
  n := jsonb_populate_record(i, p - 'id' - 'request_id' - 'pos' - 'card_id' - 'game' - 'name' - 'set_name' - 'set_code' - 'number'
        - 'image' - 'lang' - 'condition' - 'variant' - 'qty' - 'price_cents' - 'cm_url' - 'note' - 'photos');
  if n.a_condition is not null and n.a_condition not in ('MT','NM','EX','GD','LP','PL','PO') then raise exception 'trade_condition' using errcode = 'P0001'; end if;
  if n.a_lang is not null and lower(n.a_lang) !~ '^[a-z]{2,3}(-[a-z]{2,4})?$' then raise exception 'trade_bad' using errcode = 'P0001', hint = 'lang'; end if;
  update trade_items set a_lang = lower(nullif(n.a_lang, '')), a_condition = nullif(n.a_condition, ''), a_variant = n.a_variant,
    a_qty = n.a_qty, a_price_cents = n.a_price_cents, accepted = n.accepted,
    reason = nullif(left(coalesce(n.reason, ''), 1000), ''), a_note = nullif(left(coalesce(n.a_note, ''), 1000), '')
  where id = p_item;
  if r.status = 'submitted' then update trade_requests set status = 'reviewing', updated_at = now() where id = r.id;
  else update trade_requests set updated_at = now() where id = r.id; end if;
  perform trade_event(r.id, 'admin', 'item_checked', jsonb_build_object('item', i.pos,
    'before', jsonb_build_object('lang', coalesce(i.a_lang, i.lang), 'condition', coalesce(i.a_condition, i.condition), 'variant', coalesce(i.a_variant, i.variant),
                                 'qty', coalesce(i.a_qty, i.qty), 'price_cents', coalesce(i.a_price_cents, i.price_cents), 'accepted', i.accepted),
    'after', jsonb_build_object('lang', coalesce(lower(nullif(n.a_lang, '')), i.lang), 'condition', coalesce(nullif(n.a_condition, ''), i.condition),
                                'variant', coalesce(n.a_variant, i.variant), 'qty', coalesce(n.a_qty, i.qty), 'price_cents', coalesce(n.a_price_cents, i.price_cents), 'accepted', n.accepted)),
    false);
end $$;
revoke all on function public.trade_admin_item(bigint, jsonb) from public, anon;
grant execute on function public.trade_admin_item(bigint, jsonb) to authenticated;

create or replace function public.trade_admin_note(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update trade_requests set admin_note = nullif(left(coalesce(p_note, ''), 4000), ''), updated_at = now() where id = p_id;
end $$;
revoke all on function public.trade_admin_note(uuid, text) from public, anon;
grant execute on function public.trade_admin_note(uuid, text) to authenticated;

-- Send (or revise) the final offer. Percent = the one saved with the request unless p_pct is given.
create or replace function public.trade_admin_offer(p_id uuid, p_comment text default null, p_pct numeric default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r trade_requests; s trade_settings; v_pct numeric; v_market bigint; v_amount bigint; v_items jsonb; v_ver int; v_undecided int;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from trade_requests where id = p_id for update;
  if r.id is null then raise exception 'trade_bad' using errcode = 'P0001'; end if;
  if r.status not in ('submitted','reviewing','offer_sent','accepted','received') then raise exception 'trade_state' using errcode = 'P0001'; end if;
  select * into s from trade_settings where id = 1;
  select count(*) into v_undecided from trade_items where request_id = p_id and accepted is null;
  if v_undecided > 0 then raise exception 'trade_undecided' using errcode = 'P0001', hint = v_undecided || ' card(s) not accepted or rejected yet'; end if;
  v_pct := coalesce(p_pct, case when r.payout_method = 'cash' then r.cash_pct else r.credit_pct end);
  if v_pct is null or v_pct <= 0 or v_pct > 100 then raise exception 'trade_pct' using errcode = 'P0001'; end if;
  v_pct := round(v_pct, 2);
  select coalesce(sum(coalesce(a_price_cents, price_cents)::bigint * coalesce(a_qty, qty)) filter (where accepted), 0),
         coalesce(jsonb_agg(jsonb_build_object('pos', pos, 'name', name, 'set_name', set_name, 'number', number, 'accepted', accepted,
           'lang', coalesce(a_lang, lang), 'condition', coalesce(a_condition, condition), 'variant', coalesce(a_variant, variant),
           'qty', coalesce(a_qty, qty), 'price_cents', coalesce(a_price_cents, price_cents), 'reason', reason,
           'orig', jsonb_build_object('lang', lang, 'condition', condition, 'variant', variant, 'qty', qty, 'price_cents', price_cents)) order by pos), '[]'::jsonb)
    into v_market, v_items
  from trade_items where request_id = p_id;
  v_amount := trade_payout(v_market, v_pct);
  v_ver := r.offer_version + 1;
  insert into trade_offers (request_id, version, method, market_cents, pct, amount_cents, items, comment, valid_until, created_by)
  values (p_id, v_ver, r.payout_method, v_market, v_pct, v_amount, v_items, nullif(left(coalesce(p_comment, ''), 4000), ''),
          case when s.offer_valid_days is not null then now() + make_interval(days => s.offer_valid_days) end, auth.uid());
  -- A new offer replaces the old one: any earlier acceptance no longer counts, locked credit is released until re-accepted.
  perform trade_credit_set_lock(p_id, 0, 'trade:' || p_id || ':v' || v_ver || ':reoffer', 'New offer v' || v_ver);
  update trade_requests set status = 'offer_sent', offer_version = v_ver, updated_at = now() where id = p_id;
  perform trade_event(p_id, 'admin', case when v_ver = 1 then 'offer_sent' else 'offer_revised' end,
    jsonb_build_object('version', v_ver, 'market_cents', v_market, 'pct', v_pct, 'amount_cents', v_amount));
  return jsonb_build_object('version', v_ver, 'market_cents', v_market, 'amount_cents', v_amount);
end $$;
revoke all on function public.trade_admin_offer(uuid, text, numeric) from public, anon;
grant execute on function public.trade_admin_offer(uuid, text, numeric) to authenticated;

-- Status steps: received (cards are here), reject, cancel
create or replace function public.trade_admin_step(p_id uuid, p_step text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r trade_requests;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from trade_requests where id = p_id for update;
  if r.id is null then raise exception 'trade_bad' using errcode = 'P0001'; end if;
  if p_step = 'received' then
    if r.status <> 'accepted' then raise exception 'trade_state' using errcode = 'P0001', hint = 'The customer must accept the offer first.'; end if;
    update trade_requests set status = 'received', updated_at = now() where id = p_id;
  elsif p_step in ('reject','cancel') then
    if r.status in ('completed','rejected','cancelled','declined') then raise exception 'trade_state' using errcode = 'P0001'; end if;
    update trade_requests set status = case when p_step = 'reject' then 'rejected' else 'cancelled' end, closed_at = now(), updated_at = now() where id = p_id;
    perform trade_credit_set_lock(p_id, 0, 'trade:' || p_id || ':' || p_step, coalesce(p_reason, p_step));
  else
    raise exception 'trade_bad' using errcode = 'P0001';
  end if;
  perform trade_event(p_id, 'admin', p_step, jsonb_build_object('reason', nullif(left(coalesce(p_reason, ''), 1000), '')));
end $$;
revoke all on function public.trade_admin_step(uuid, text, text) from public, anon;
grant execute on function public.trade_admin_step(uuid, text, text) to authenticated;

-- Finish a trade after the cards were checked. Credit: the locked credit becomes available. Cash: records "paid in person".
-- Only once: a second call fails (status is then 'completed'; ledger ref is unique).
create or replace function public.trade_admin_complete(p_id uuid, p_ref text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r trade_requests; o trade_offers;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from trade_requests where id = p_id for update;
  if r.id is null then raise exception 'trade_bad' using errcode = 'P0001'; end if;
  if r.status <> 'received' then raise exception 'trade_state' using errcode = 'P0001', hint = 'Mark the cards as received and checked first.'; end if;
  select * into o from trade_offers where request_id = p_id and version = r.offer_version;
  if o.id is null or o.decision is distinct from 'accepted' then raise exception 'trade_state' using errcode = 'P0001', hint = 'The customer has not accepted the latest offer.'; end if;
  if o.method = 'credit' then
    if r.user_id is null then raise exception 'trade_state' using errcode = 'P0001', hint = 'The customer account no longer exists.'; end if;
    if r.locked_cents <> o.amount_cents then raise exception 'trade_state' using errcode = 'P0001', hint = 'Locked credit does not match the offer.'; end if;
    insert into store_credit_ledger (user_id, locked_delta, available_delta, kind, request_id, ref, note, by)
    values (r.user_id, -o.amount_cents, o.amount_cents, 'trade_unlock', p_id, 'trade:' || p_id || ':unlock', 'Trade ' || r.ref || ' checked', auth.uid());
    update trade_requests set locked_cents = 0 where id = p_id;
  else
    if r.paid_at is not null then raise exception 'trade_paid' using errcode = 'P0001'; end if;
    update trade_requests set paid_at = now(), paid_by = auth.uid(), paid_ref = nullif(left(coalesce(p_ref, ''), 200), ''),
      paid_note = nullif(left(coalesce(p_note, ''), 1000), '') where id = p_id;
  end if;
  update trade_requests set status = 'completed', completed_at = now(), closed_at = now(), updated_at = now() where id = p_id;
  perform trade_event(p_id, 'admin', 'completed', jsonb_build_object('method', o.method, 'amount_cents', o.amount_cents, 'ref', nullif(p_ref, '')));
end $$;
revoke all on function public.trade_admin_complete(uuid, text, text) from public, anon;
grant execute on function public.trade_admin_complete(uuid, text, text) to authenticated;

-- Admin correction of a customer's available credit (never below 0). p_key makes a retried click count once.
create or replace function public.store_credit_adjust(p_user uuid, p_cents bigint, p_note text, p_key uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_av bigint;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_cents = 0 or abs(p_cents) > 10000000 or length(coalesce(trim(p_note), '')) < 3 then raise exception 'credit_bad' using errcode = 'P0001', hint = 'Amount and a reason are needed.'; end if;
  perform pg_advisory_xact_lock(hashtext('credit:' || p_user::text));
  select coalesce(sum(available_delta), 0) into v_av from store_credit_ledger where user_id = p_user;
  if v_av + p_cents < 0 then raise exception 'credit_negative' using errcode = 'P0001'; end if;
  insert into store_credit_ledger (user_id, available_delta, kind, ref, note, by)
  values (p_user, p_cents, 'adjust', 'adjust:' || p_key, left(p_note, 500), auth.uid()) on conflict (ref) do nothing;
  return store_credit_balance(p_user);
end $$;
revoke all on function public.store_credit_adjust(uuid, bigint, text, uuid) from public, anon;
grant execute on function public.store_credit_adjust(uuid, bigint, text, uuid) to authenticated;

-- Numbers for the admin page. Estimates and real money are kept apart.
create or replace function public.trade_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'total', (select count(*) from trade_requests),
    'open', (select count(*) from trade_requests where status in ('submitted','reviewing','offer_sent','accepted','received')),
    'to_review', (select count(*) from trade_requests where status in ('submitted','reviewing')),
    'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from trade_requests group by 1) x),
    'cash_paid_cents', (select coalesce(sum(o.amount_cents), 0) from trade_requests r join trade_offers o on o.request_id = r.id and o.version = r.offer_version
                         where r.status = 'completed' and o.method = 'cash'),
    'credit_issued_cents', (select coalesce(sum(available_delta), 0) from store_credit_ledger where kind = 'trade_unlock'),
    'credit_locked_cents', (select coalesce(sum(locked_delta), 0) from store_credit_ledger),
    'cards_acquired', (select coalesce(sum(coalesce(i.a_qty, i.qty)), 0) from trade_items i join trade_requests r on r.id = i.request_id
                       where r.status = 'completed' and i.accepted),
    'avg_completed_cents', (select coalesce(round(avg(o.amount_cents)), 0) from trade_requests r join trade_offers o on o.request_id = r.id and o.version = r.offer_version where r.status = 'completed'),
    'method', (select coalesce(jsonb_object_agg(payout_method, n), '{}'::jsonb) from (select payout_method, count(*) n from trade_requests group by 1) x),
    'games', (select coalesce(jsonb_object_agg(game, n), '{}'::jsonb) from (select game, count(*) n from trade_items group by 1) x),
    'avg_hours', (select round(extract(epoch from avg(completed_at - created_at)) / 3600) from trade_requests where completed_at is not null)
  );
end $$;
revoke all on function public.trade_stats() from public, anon;
grant execute on function public.trade_stats() to authenticated;

-- ─── Card search for the trade page (any game, no stock needed) ───
-- p = { game, q, names[] (extra names, e.g. the English Pokémon name for "Glurak"), set_id, number, page }
-- Names use the existing full-text index (tcg_cards_name) so it stays fast for 100,000+ cards.
create or replace function public.trade_card_search(p jsonb)
returns table (id bigint, name text, number text, rarity text, image_small text, set_id bigint, set_name text, set_code text,
  set_lang text, region text, release_date date, total bigint)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_game text := coalesce(p ->> 'game', 'pokemon'); v_set bigint := nullif(p ->> 'set_id', '')::bigint;
  v_num text := nullif(trim(coalesce(p ->> 'number', '')), ''); v_page int := least(greatest(coalesce((p ->> 'page')::int, 0), 0), 50);
  v_terms text[]; v_tsq tsquery; t text; q text;
begin
  if v_game not in ('pokemon','onepiece','yugioh','magic','riftbound') then return; end if;
  -- One tsquery per name: every word as a prefix ("char ex" → char:* & ex:*); names are OR-ed.
  select coalesce(array_agg(x), '{}') into v_terms from (
    select distinct left(trim(x), 80) x from jsonb_array_elements_text(coalesce(p -> 'names', '[]'::jsonb) || jsonb_build_array(coalesce(p ->> 'q', ''))) x
    where length(trim(x)) >= 2 limit 6) y;
  foreach t in array v_terms loop
    q := (select string_agg(quote_literal(w) || ':*', ' & ') from regexp_split_to_table(lower(regexp_replace(t, '[^[:alnum:][:space:]]+', ' ', 'g')), '\s+') w where w <> '');
    if q is not null then v_tsq := case when v_tsq is null then to_tsquery('simple', q) else v_tsq || to_tsquery('simple', q) end; end if;
  end loop;
  if v_tsq is null and v_set is null then return; end if;   -- needs a name or a set
  return query
  select c.id, c.name, c.number, c.rarity, c.image_small, s.id, coalesce(s.name_noctaris, s.name), s.code, s.lang, s.region, s.release_date,
    count(*) over ()
  from tcg_cards c join tcg_sets s on s.id = c.set_id
  where c.game = v_game
    and (v_tsq is null or to_tsvector('simple', c.name) @@ v_tsq)
    and (v_set is null or c.set_id = v_set)
    and (v_num is null or card_number_key(c.number) = card_number_key(v_num) or c.number ilike v_num || '/%')
  order by s.release_date desc nulls last, s.id, c.number_sort nulls last, c.number, c.id
  limit 30 offset v_page * 30;
end $$;
grant execute on function public.trade_card_search(jsonb) to anon, authenticated;

-- ─── Photos: private bucket, own folder only, pictures ≤ 10 MB ────
insert into storage.buckets (id, name, public) values ('trade-photos', 'trade-photos', false)
on conflict (id) do update set public = false;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg','image/png','image/webp']
    where id = 'trade-photos';
  end if;
end $$;

drop policy if exists "trade photos upload own" on storage.objects;
create policy "trade photos upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'trade-photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "trade photos read own or admin" on storage.objects;
create policy "trade photos read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'trade-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "trade photos delete own unsent" on storage.objects;
create policy "trade photos delete own unsent" on storage.objects for delete to authenticated
  using (bucket_id = 'trade-photos' and (storage.foldername(name))[1] = auth.uid()::text
         and not exists (select 1 from public.trade_items i where name = any(i.photos)));
