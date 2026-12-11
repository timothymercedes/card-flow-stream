-- Removes the vehicle guards only (vehicle sales would then depend on the screens alone). Keeps the switch,
-- its history and every record. Use only with the Owner's approval; recovery-undo.sql puts the guards back.
drop trigger if exists a00_vehicle_lock on public.listings;
drop trigger if exists a00_vehicle_lock on public.listing_bids;
drop trigger if exists a00_vehicle_lock on public.offers;
drop trigger if exists a00_vehicle_lock on public.cart_items;
drop trigger if exists a00_vehicle_lock on public.orders;
drop trigger if exists a00_vehicle_lock on public.listing_boosts;
drop trigger if exists a00_vehicle_lock on public.auction_queue;
drop trigger if exists a00_vehicle_lock on public.vault_cards;
