-- Rehearsal only. Refuses to run once any postage charge is recorded: production is switched off with recovery.sql.
do $$ begin
  if exists (select 1 from public.seller_postage_charges) or exists (select 1 from public.seller_postage_settings_history) then raise exception 'Postage charges are recorded. Use recovery.sql; records are never deleted.'; end if;
end $$;
drop function if exists public.set_seller_postage_settings(uuid, boolean, integer, text), public.seller_postage_refunded(uuid, text, integer), public.decide_seller_postage(uuid, uuid, integer, text),
  public.dispute_seller_postage(uuid, text), public.seller_postage_collect(uuid, text), public.seller_postage_give_back(uuid, text),
  public.seller_postage_charge(uuid, text, text, integer, integer, integer, integer, text, text), public.seller_postage_tell(uuid, text);
drop table if exists public.seller_postage_events, public.seller_postage_applications, public.seller_postage_charges, public.seller_postage_settings_history, public.seller_postage_settings;
drop function if exists public.seller_postage_events_permanent();
