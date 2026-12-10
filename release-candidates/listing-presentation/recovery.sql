-- Switch off only the cover lookup. No listing, Vault item, image or history is changed.
REVOKE EXECUTE ON FUNCTION public.public_listing_presentation(uuid[]) FROM anon, authenticated, service_role;
