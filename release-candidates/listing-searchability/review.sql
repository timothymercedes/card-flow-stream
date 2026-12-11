-- Read-only: listings whose category is missing and cannot be decided without the seller.
SELECT id, title, department, auction_status, closed_at IS NOT NULL AS closed, created_at FROM public.listings WHERE is_demo = false AND category IS NULL ORDER BY created_at DESC;
