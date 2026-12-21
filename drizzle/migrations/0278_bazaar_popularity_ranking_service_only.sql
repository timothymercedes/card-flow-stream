-- The shared database grants new functions to anon/authenticated by default, so REVOKE FROM PUBLIC alone
-- left the ranking readable from browsers. Order activity is not public: make it service-only as approved.
REVOKE EXECUTE ON FUNCTION public.bazaar_popular_product_ids(uuid, integer, integer) FROM anon, authenticated;