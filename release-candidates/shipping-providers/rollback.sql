-- Rehearsal only. Refuses to run once any change was recorded: production is switched off with recovery.sql.
do $$ begin
  if exists (select 1 from public.shipping_provider_settings_history) then raise exception 'Provider changes are recorded. Use recovery.sql; records are never deleted.'; end if;
end $$;
drop function if exists public.set_shipping_provider_enabled(uuid, text, boolean, text);
drop table if exists public.shipping_provider_settings_history;
drop table if exists public.shipping_provider_settings;
