create trigger a00_vehicle_lock before insert or update on public.listings for each row execute function public.vehicle_lock_listings();
create trigger a00_vehicle_lock before insert on public.listing_bids for each row execute function public.vehicle_lock_listing_activity();
create trigger a00_vehicle_lock before insert on public.offers for each row execute function public.vehicle_lock_listing_activity();
create trigger a00_vehicle_lock before insert on public.cart_items for each row execute function public.vehicle_lock_listing_activity();
create trigger a00_vehicle_lock before insert on public.orders for each row execute function public.vehicle_lock_listing_activity();
create trigger a00_vehicle_lock before insert on public.listing_boosts for each row execute function public.vehicle_lock_listing_activity();
create trigger a00_vehicle_lock before insert or update of title, description on public.auction_queue for each row execute function public.vehicle_lock_auction_queue();
create trigger a00_vehicle_lock before insert or update on public.vault_cards for each row execute function public.vehicle_lock_vault();
