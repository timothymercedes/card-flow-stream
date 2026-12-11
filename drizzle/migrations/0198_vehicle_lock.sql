-- Temporary Automotive Vehicle Lock (Owner directive, Dec 11 2026).
-- Complete vehicles are "Coming Soon"; automotive parts and accessories are untouched.
-- Adds: one Owner-only switch (off), its history, one text rule and guards on the places a vehicle
-- could be listed, bid on, offered on, added to a cart or ordered. Replaces no existing function,
-- deletes nothing and changes no existing record. The word patterns are generated from
-- src/lib/vehicleLock.ts, and both sides are checked against cases.tsv, so screens and database share one rule.

create table if not exists public.vehicle_marketplace_control (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  reason text,
  changed_by uuid,
  changed_at timestamptz
);
insert into public.vehicle_marketplace_control (id, enabled) values (true, false) on conflict (id) do nothing;
create table if not exists public.vehicle_marketplace_control_history (
  id bigint generated always as identity primary key,
  enabled boolean not null,
  reason text not null,
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);
alter table public.vehicle_marketplace_control enable row level security;
alter table public.vehicle_marketplace_control_history enable row level security;
revoke all on public.vehicle_marketplace_control, public.vehicle_marketplace_control_history from public, anon, authenticated;

create or replace function public.vehicle_sales_enabled() returns boolean
language sql stable security definer set search_path = public as $fn$
  select coalesce((select enabled from public.vehicle_marketplace_control where id), false)
$fn$;

create or replace function public.listing_reads_as_vehicle(_department text, _title text, _description text, _details jsonb)
returns boolean language plpgsql immutable set search_path = public as $fn$
declare
  d jsonb := case when jsonb_typeof(_details) = 'object' then _details else '{}'::jsonb end;
  auto boolean := coalesce(_department, '') = 'automotive';
  t text := lower(coalesce(_title, '') || ' ' || coalesce(_description, ''));
  title text := lower(coalesce(_title, ''));
  yr boolean; mk boolean; nn boolean; pt boolean;
begin
  -- Replica and part words are read in the title only, so a description cannot be used to disguise a vehicle.
  if auto and lower(btrim(coalesce(d->>'type', ''))) in ('cars & suvs','trucks','motorcycles','atvs & utvs','rvs & campers','commercial vehicles','trailers & other vehicles','vehicles') then return true; end if;
  if auto and (btrim(coalesce(d->>'mileage','')) <> '' or btrim(coalesce(d->>'odometer_status','')) <> '' or btrim(coalesce(d->>'vin','')) <> ''
     or btrim(coalesce(d->>'vin_masked','')) <> '' or btrim(coalesce(d->>'vehicle_type','')) <> '' or btrim(coalesce(d->>'title_status','')) <> ''
     or btrim(coalesce(d->>'transmission','')) <> '') then return true; end if;
  if title ~ $re$\y(hot wheels|matchbox|diecast|die-cast|die cast|toy|toys|model kit|scale model|1[:/][0-9]{2}|rc|remote control|lego|funko|poster|card|cards|sticker|stickers|decal|decals|manual|brochure|keychain|power wheels|ride on|ride-on|pedal car|book|magazine|video game|game|ps4|ps5|xbox|nintendo|shirt|hoodie|hat|sign|print|photo)\y$re$ then return false; end if;
  if t ~ $re$\yvin\y[^a-z0-9]{0,5}[a-hj-npr-z0-9]{11,17}\y$re$ then return true; end if;
  yr := t ~ $re$\y(19[0-9]{2}|20[0-3][0-9])\y$re$; mk := t ~ $re$\y(ford|chevrolet|chevy|gmc|dodge|ram|jeep|chrysler|cadillac|buick|lincoln|tesla|toyota|honda|nissan|mazda|subaru|mitsubishi|lexus|acura|infiniti|hyundai|kia|genesis|bmw|mercedes|audi|volkswagen|vw|porsche|volvo|jaguar|land rover|range rover|fiat|alfa romeo|ferrari|lamborghini|maserati|bentley|mclaren|harley|yamaha|kawasaki|suzuki|ducati|triumph|polaris|can-am|freightliner|peterbilt|kenworth|mack|winnebago|airstream|rivian|lucid|pontiac|saturn|oldsmobile|mercury|hummer|saab|scion|isuzu)\y$re$; nn := t ~ $re$\y(sedan|coupe|convertible|hatchback|minivan|suv|pickup truck|pickup|motorcycle|motorbike|dirt bike|atv|utv|side by side|four wheeler|quad bike|rv|motorhome|camper van|travel trailer|fifth wheel|semi truck|box truck|dump truck|tow truck|cargo van|utility trailer|enclosed trailer|car hauler|golf cart)\y$re$; pt := title ~ $re$\y(part|parts|fits|fit|compatible|oem|aftermarket|set of|pair of|wheel|wheels|rim|rims|tire|tires|bumper|hood|fender|grille|door|engine|motor|transmission|headlight|headlights|taillight|taillights|light|lights|mirror|seat|seats|cover|covers|mat|mats|battery|exhaust|muffler|radiator|alternator|starter|brake|brakes|rotor|rotors|shock|shocks|strut|struts|filter|sensor|stereo|radio|speaker|speakers|charger|mount|holder|rack|hitch|helmet|jacket|gloves|stand|lift|jack|tool|tools|kit|wax|polish|cleaner|shell|cap|key|fob|emblem|badge|spoiler|tent|awning|tarp|ramp|ramps|winch|plow|trim|panel|console|dash|dashboard|steering wheel|axle|carburetor|turbo|intake|harness|module|pump|hose|belt|bulb|bulbs|wiper|wipers|antenna|camera|gps|dash cam|liner|tonneau|toolbox)\y$re$;
  if (mk or nn) and t ~ $re$\y((clean|clear|salvage|rebuilt|branded|lien free) title|title in hand|runs and drives|odometer reads|one owner|carfax)\y$re$ and not pt then return true; end if;
  if yr and (mk or nn) and t ~ $re$\y[0-9]{1,3}(,[0-9]{3}| ?k)? (original |actual |highway )?(miles|mi)\y$re$ and not pt then return true; end if;
  if yr and nn and not pt then return true; end if;
  if auto and yr and mk and not pt then return true; end if;
  return false;
end $fn$;

create or replace function public.vehicle_lock_refuse() returns void language plpgsql as $fn$
begin
  raise exception 'Vehicle sales are coming soon on PullBid Live. Parts and accessories can be listed and bought now. (VEHICLE_SALES_COMING_SOON)' using errcode = 'P0001';
end $fn$;

-- Whether a listing is a locked vehicle right now.
create or replace function public.vehicle_lock_holds_listing(_listing uuid) returns boolean
language sql stable security definer set search_path = public as $fn$
  select not public.vehicle_sales_enabled() and coalesce((select public.listing_reads_as_vehicle(l.department, l.title, l.description, l.product_details) from public.listings l where l.id = _listing), false)
$fn$;

create or replace function public.vehicle_lock_listings() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if public.vehicle_sales_enabled() or not public.listing_reads_as_vehicle(new.department, new.title, new.description, new.product_details) then return new; end if;
  -- A vehicle record that already exists is preserved and may still be closed or hidden, never reopened or changed.
  if tg_op = 'UPDATE' and public.listing_reads_as_vehicle(old.department, old.title, old.description, old.product_details)
     and new.title is not distinct from old.title and new.description is not distinct from old.description
     and new.product_details is not distinct from old.product_details and new.department is not distinct from old.department
     and new.price is not distinct from old.price and new.buy_now_price is not distinct from old.buy_now_price
     and new.starting_bid is not distinct from old.starting_bid and new.is_auction = old.is_auction
     and new.accepts_offers = old.accepts_offers and new.accepts_trades = old.accepts_trades
     and new.listing_type = old.listing_type and new.quantity = old.quantity and new.channel = old.channel
     and (new.visibility = old.visibility or new.visibility <> 'public')
     and (new.closed_at is not null or old.closed_at is null)
     and (new.auction_ends_at is not distinct from old.auction_ends_at) then
    return new;
  end if;
  perform public.vehicle_lock_refuse();
  return new;
end $fn$;
drop trigger if exists a00_vehicle_lock on public.listings;
create trigger a00_vehicle_lock before insert or update on public.listings for each row execute function public.vehicle_lock_listings();

-- New activity on a vehicle listing: bids, offers, cart entries, orders and boosts. Existing rows are never touched,
-- so an order that already exists can still be shipped, refunded or disputed.
create or replace function public.vehicle_lock_listing_activity() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if new.listing_id is not null and public.vehicle_lock_holds_listing(new.listing_id) then perform public.vehicle_lock_refuse(); end if;
  return new;
end $fn$;
drop trigger if exists a00_vehicle_lock on public.listing_bids;
create trigger a00_vehicle_lock before insert on public.listing_bids for each row execute function public.vehicle_lock_listing_activity();
drop trigger if exists a00_vehicle_lock on public.offers;
create trigger a00_vehicle_lock before insert on public.offers for each row execute function public.vehicle_lock_listing_activity();
drop trigger if exists a00_vehicle_lock on public.cart_items;
create trigger a00_vehicle_lock before insert on public.cart_items for each row execute function public.vehicle_lock_listing_activity();
drop trigger if exists a00_vehicle_lock on public.orders;
create trigger a00_vehicle_lock before insert on public.orders for each row execute function public.vehicle_lock_listing_activity();
drop trigger if exists a00_vehicle_lock on public.listing_boosts;
create trigger a00_vehicle_lock before insert on public.listing_boosts for each row execute function public.vehicle_lock_listing_activity();

-- Live shows: an item queued for sale may not be a complete vehicle. Automotive shows selling parts are unaffected.
create or replace function public.vehicle_lock_auction_queue() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if public.vehicle_sales_enabled() then return new; end if;
  if public.listing_reads_as_vehicle((select s.category from public.live_streams s where s.id = new.stream_id), new.title, new.description, '{}'::jsonb) then
    perform public.vehicle_lock_refuse();
  end if;
  return new;
end $fn$;
drop trigger if exists a00_vehicle_lock on public.auction_queue;
create trigger a00_vehicle_lock before insert or update of title, description on public.auction_queue for each row execute function public.vehicle_lock_auction_queue();

-- Vault: a vehicle may be kept as a record, but it cannot be opened to offers or trades.
create or replace function public.vehicle_lock_vault() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if (new.accept_offers or new.accept_trades or new.trade_plus_cash) and not public.vehicle_sales_enabled()
     and public.listing_reads_as_vehicle(new.category, new.name, new.description, '{}'::jsonb) then
    new.accept_offers := false; new.accept_trades := false; new.trade_plus_cash := false;
  end if;
  return new;
end $fn$;
drop trigger if exists a00_vehicle_lock on public.vault_cards;
create trigger a00_vehicle_lock before insert or update on public.vault_cards for each row execute function public.vehicle_lock_vault();

-- What every screen may know: only whether vehicle sales are open.
create or replace function public.vehicle_marketplace_state() returns jsonb
language sql stable security definer set search_path = public as $fn$
  select jsonb_build_object('enabled', public.vehicle_sales_enabled())
$fn$;

-- Owner only: the switch, its history and what vehicle records exist.
create or replace function public.owner_vehicle_marketplace_state() returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare c public.vehicle_marketplace_control;
begin
  if not public.has_role(auth.uid(), 'owner'::app_role) then raise exception 'forbidden: owner role required'; end if;
  select * into c from public.vehicle_marketplace_control where id;
  return jsonb_build_object(
    'enabled', coalesce(c.enabled, false), 'reason', c.reason, 'changed_at', c.changed_at,
    'vehicle_listings', (select count(*) from public.listings l where public.listing_reads_as_vehicle(l.department, l.title, l.description, l.product_details)),
    'vehicle_orders', (select count(*) from public.orders o join public.listings l on l.id = o.listing_id where public.listing_reads_as_vehicle(l.department, l.title, l.description, l.product_details)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('enabled', h.enabled, 'reason', h.reason, 'changed_at', h.changed_at) order by h.changed_at desc, h.id desc)
                         from (select * from public.vehicle_marketplace_control_history order by changed_at desc, id desc limit 20) h), '[]'::jsonb));
end $fn$;

create or replace function public.owner_set_vehicle_marketplace(_enabled boolean, _reason text, _confirm text default null) returns jsonb
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.has_role(auth.uid(), 'owner'::app_role) then raise exception 'forbidden: owner role required'; end if;
  if _enabled is null then raise exception 'Choose on or off'; end if;
  if length(btrim(coalesce(_reason, ''))) < 10 then raise exception 'Write a reason of at least 10 characters'; end if;
  if _enabled and coalesce(_confirm, '') <> 'ACTIVATE VEHICLES' then raise exception 'Type ACTIVATE VEHICLES to switch vehicle sales on'; end if;
  update public.vehicle_marketplace_control set enabled = _enabled, reason = btrim(_reason), changed_by = auth.uid(), changed_at = now() where id;
  insert into public.vehicle_marketplace_control_history (enabled, reason, changed_by) values (_enabled, btrim(_reason), auth.uid());
  return jsonb_build_object('enabled', _enabled);
end $fn$;

revoke all on function public.vehicle_sales_enabled(), public.vehicle_lock_holds_listing(uuid), public.vehicle_lock_refuse(), public.vehicle_lock_listings(),
  public.vehicle_lock_listing_activity(), public.vehicle_lock_auction_queue(), public.vehicle_lock_vault(),
  public.owner_vehicle_marketplace_state(), public.owner_set_vehicle_marketplace(boolean, text, text), public.vehicle_marketplace_state() from public, anon, authenticated;
grant execute on function public.vehicle_marketplace_state() to anon, authenticated, service_role;
grant execute on function public.owner_vehicle_marketplace_state(), public.owner_set_vehicle_marketplace(boolean, text, text) to authenticated;
