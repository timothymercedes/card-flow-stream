grant execute on function public.store_appearance_mine(), public.store_appearance_save(jsonb, jsonb) to authenticated;
grant execute on function public.store_appearance_public(uuid) to anon, authenticated;
