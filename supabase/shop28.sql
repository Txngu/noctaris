-- shop28.sql – CardCorpus pictures for cards WITHOUT a picture (run after shop27b.sql; safe to run twice).
-- Only cards whose picture is empty are filled. Cards that already have a picture, products, stock, prices,
-- binders and orders are not touched.

-- CardCorpus confirmed in writing (Dec 2026): commercial use, embedding and self-hosting of their pictures are allowed.
-- The Pokémon artwork itself stays © The Pokémon Company / Nintendo / Creatures / GAME FREAK – tracked separately.
update public.catalog_sources
   set use_images = true,
       licence_note = 'Data: CC BY 4.0. Pictures: written permission from CardCorpus (Dec 2026) for commercial use, embedding and self-hosting. Artwork copyright (The Pokémon Company, Nintendo, Creatures, GAME FREAK, artists) is NOT included.',
       updated_at = now()
 where id = 'cardcorpus';

-- fast list of cards without picture (the picture fill pages through them by id)
create index if not exists tcg_cards_no_picture on public.tcg_cards (id) where image_small is null;

-- p_rows: [{id, image_small, image_large, picture_id, external_id}]
create or replace function public.catalog_set_pictures(p_provider text, p_rows jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'admins only'; end if;
  with r as (
    select (x->>'id')::bigint id, x->>'image_small' s, x->>'image_large' l, x->>'picture_id' pic, x->>'external_id' ext
      from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x
  ), u as (
    update tcg_cards t
       set image_small = r.s, image_large = r.l, image_note = p_provider,
           details = coalesce(t.details, '{}'::jsonb) || jsonb_build_object('picture_source', p_provider, 'picture_id', r.pic, 'artwork_rights', 'third-party')
      from r
     where t.id = r.id and t.image_small is null and t.image_large is null   -- never replace an existing picture
    returning t.id, t.set_id, r.ext
  ), x as (
    insert into card_xref (provider, external_id, card_id, set_id, number_key, name)
    select p_provider, u.ext, u.id, u.set_id, card_number_key(t.number), t.name from u join tcg_cards t on t.id = u.id
    on conflict do nothing
    returning 1
  )
  select count(*) into n from u;
  return n;
end $$;
revoke all on function public.catalog_set_pictures(text, jsonb) from public, anon;
grant execute on function public.catalog_set_pictures(text, jsonb) to authenticated, service_role;
