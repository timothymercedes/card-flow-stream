-- UNAPPLIED REVIEW CANDIDATE ONLY. No grants/RLS/storage/public visitor changes.
-- Independent personal/store settings; reviewed handlers must validate the JSON schema.
BEGIN;
ALTER TABLE public.personal_social_identities ADD COLUMN IF NOT EXISTS appearance jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(appearance)='object' AND octet_length(appearance::text)<=8192);
COMMENT ON COLUMN public.personal_social_identities.appearance IS
 'Owner social appearance: avatar shape/size/position; cover mode, overlay, panel order and crop metadata. Never account contact or store branding.';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS store_appearance jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(store_appearance)='object' AND octet_length(store_appearance::text)<=8192);
COMMENT ON COLUMN public.profiles.store_appearance IS
 'Independent commerce appearance: logo/banner crop metadata, overlay, header layout, product grid density/image ratio, featured layout. No social fields.';
COMMIT;