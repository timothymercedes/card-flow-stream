-- REHEARSAL ONLY. Refuses to run once a profile or a ledger line exists; use recovery.sql in production.
do $$ begin
  if exists (select 1 from public.seller_shipping_profiles) or exists (select 1 from public.shipping_ledger) then
    raise exception 'Records exist. Use recovery.sql, which keeps them.';
  end if;
end $$;
drop function if exists public.shipping_ledger_unassigned_cents(uuid);
drop table if exists public.shipping_ledger;
drop function if exists public.shipping_ledger_append_only();
drop table if exists public.seller_shipping_profiles;
drop function if exists public.seller_shipping_profiles_touch();
