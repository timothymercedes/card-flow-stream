-- Live queue items are sold, so they carry the same 2–10 real photos as listings.
-- Additive only: existing queue items keep working with their single cover image.
ALTER TABLE public.auction_queue ADD COLUMN IF NOT EXISTS photos jsonb;
COMMENT ON COLUMN public.auction_queue.photos IS 'Real photos of the item (2–10 https URLs, never AI images); image_url mirrors the first one.';
