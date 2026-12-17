-- shop33.sql – payment check (run after shop32.sql; safe to run twice). No stock or order data is changed.
-- 1) Every order remembers whether Stripe was in TEST mode (no real money) and what Stripe really charged.
alter table public.orders add column if not exists test_mode boolean not null default false;
alter table public.orders add column if not exists paid_cents int;
alter table public.orders add column if not exists payment_note text;

-- 2) The thank-you page no longer trusts the address bar: it asks the database whether Stripe confirmed
--    the payment for exactly this payment session (the long random session id from Stripe).
create or replace function public.order_check(p_session text)
returns table (number bigint, status text, test_mode boolean)
language sql stable security definer set search_path = public as $$
  select o.number, o.status, o.test_mode from orders o where o.stripe_session_id = p_session and length(p_session) > 20 limit 1;
$$;
grant execute on function public.order_check(text) to anon, authenticated;
