-- ════════════════════════════════════════════════════════════════
-- shop47.sql – Website QR codes + print queue (owner, 2 Jan 2027)
--
-- • Website QR codes are saved here (one at a time, no bulk creation) and can be reprinted, edited, duplicated, archived.
-- • Print queue: saved QR codes with a number of copies. A label counts as printed only when the admin confirms it.
-- • Website QR codes are separate from anything in the inventory: nothing here reads or changes stock.
-- • Admin only (is_admin()). Visitors and customers can't read or write anything.
-- • Addresses: https only, no user:password@, no tokens/keys in the address.
-- Non-destructive and idempotent: safe to run twice.
-- ════════════════════════════════════════════════════════════════

create table if not exists public.qr_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);
create unique index if not exists qr_categories_name on public.qr_categories (lower(trim(name)));

create or replace function public.qr_url_ok(p text) returns boolean
language sql immutable set search_path = public as $$
  select p is not null and length(p) <= 2000
    and p ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?(/|\?|#|$)'
    and p !~ '[[:space:]<>"]'
    and p !~* '(access_token|refresh_token|id_token|apikey|api_key|sb_secret|sb_publishable|[?&#](token|key|secret|password|pwd|auth)=)';
$$;

create table if not exists public.qr_codes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  url text not null check (public.qr_url_ok(url)),
  destination text not null default 'custom' check (length(destination) <= 60),   -- page key, 'product', 'social', 'external', 'custom'
  title text not null default '' check (length(title) <= 80),
  description text not null default '' check (length(description) <= 200),
  custom_text text not null default '' check (length(custom_text) <= 120),
  category_id uuid references public.qr_categories on delete set null,
  ecc text not null default 'M' check (ecc in ('L','M','Q','H')),
  branding boolean not null default true,
  label jsonb not null default '{"template":"large","w_mm":89,"h_mm":28}'::jsonb check (jsonb_typeof(label) = 'object' and length(label::text) <= 2000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists qr_codes_list on public.qr_codes (archived, updated_at desc);

create table if not exists public.print_queue (
  id bigserial primary key,
  kind text not null check (kind in ('website_qr')),        -- inventory labels can be added as another kind later, kept separate
  qr_id uuid references public.qr_codes on delete cascade,
  copies int not null default 1 check (copies between 1 and 500),
  pos int not null default 0,
  status text not null default 'queued' check (status in ('queued','printed')),
  added_at timestamptz not null default now(),
  added_by uuid,
  printed_at timestamptz,
  printed_by uuid,
  check (kind <> 'website_qr' or qr_id is not null)
);
create index if not exists print_queue_open on public.print_queue (status, pos, id);

alter table public.qr_categories enable row level security;
alter table public.qr_codes enable row level security;
alter table public.print_queue enable row level security;
drop policy if exists "qr categories admin" on public.qr_categories;
create policy "qr categories admin" on public.qr_categories for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "qr codes admin" on public.qr_codes;
create policy "qr codes admin" on public.qr_codes for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "print queue admin" on public.print_queue;
create policy "print queue admin" on public.print_queue for all using (public.is_admin()) with check (public.is_admin());
revoke all on public.qr_categories, public.qr_codes, public.print_queue from anon, authenticated;
revoke all on sequence public.print_queue_id_seq from anon, authenticated;
grant select, insert, update, delete on public.qr_categories, public.qr_codes, public.print_queue to authenticated;
grant usage on sequence public.print_queue_id_seq to authenticated;

create or replace function public.qr_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, auth.uid()); end if;
  return new;
end $$;
drop trigger if exists qr_touch on public.qr_codes;
create trigger qr_touch before insert or update on public.qr_codes for each row execute function public.qr_touch();

-- Confirm labels as printed (only after the admin saw they came out right).
create or replace function public.print_queue_done(p_ids bigint[])
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update print_queue set status = 'printed', printed_at = now(), printed_by = auth.uid()
  where id = any(p_ids) and status = 'queued';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.print_queue_done(bigint[]) from public, anon;
grant execute on function public.print_queue_done(bigint[]) to authenticated;
