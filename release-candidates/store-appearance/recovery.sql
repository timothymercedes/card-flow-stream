-- Production switch-off: closes the entry points and keeps every saved look and draft.
-- Storefronts fall back to the standard PullBid Live look. Reversed by recovery-undo.sql.
revoke execute on function public.store_appearance_mine(), public.store_appearance_save(jsonb, jsonb) from authenticated;
revoke execute on function public.store_appearance_public(uuid) from anon, authenticated;
