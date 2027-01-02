-- shop45.sql – Usage meter for the admin "Today" page (owner, 1 Jan 2027: "tell me when the Pro maximum is near").
-- Read-only: reports database size and file storage size. Changes no data. Safe to run twice.
-- Only admins can call it (is_admin()); visitors and normal customers are denied.

create or replace function public.admin_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  db_bytes bigint := pg_database_size(current_database());
  files_bytes bigint := null;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  -- File storage (pictures). Only if the storage schema exists (it always does on Supabase).
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'objects' and column_name = 'metadata') then
    execute 'select coalesce(sum((metadata->>''size'')::bigint), 0) from storage.objects' into files_bytes;
  end if;
  return jsonb_build_object('db_bytes', db_bytes, 'files_bytes', files_bytes, 'at', now());
end;
$$;

revoke all on function public.admin_usage() from public;
revoke all on function public.admin_usage() from anon;
grant execute on function public.admin_usage() to authenticated;
