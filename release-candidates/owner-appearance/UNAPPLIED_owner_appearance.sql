-- UNAPPLIED REVIEW PROPOSAL — NOT A REGISTERED MIGRATION.
-- Do not run against shared/production data without separate explicit approval.
-- No grants, RLS, storage policies, public projections, visitor release, payments or orders change here.
BEGIN;

ALTER TABLE public.personal_social_identities
  ADD COLUMN IF NOT EXISTS public_location text
    CHECK (public_location IS NULL OR length(public_location) <= 120),
  ADD COLUMN IF NOT EXISTS appearance jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(appearance) = 'object' AND octet_length(appearance::text) <= 8192);

COMMENT ON COLUMN public.personal_social_identities.public_location IS
  'Explicit public social location only; never copy or infer from private mailing/contact fields.';
COMMENT ON COLUMN public.personal_social_identities.appearance IS
  'Personal-only avatar/cover presentation: shape, size, position, cover mode, overlay, panel order and bounded crops. No store fields.';

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS store_appearance jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(store_appearance) = 'object' AND octet_length(store_appearance::text) <= 8192);

COMMENT ON COLUMN public.profiles.store_appearance IS
  'Store-only commerce presentation: header/logo geometry, overlay, grid density/image ratio, featured arrangement and section order. No personal social fields.';

-- Media approval remains a separate prerequisite. These states do not approve existing rows.
ALTER TABLE public.personal_social_media
  ADD COLUMN IF NOT EXISTS review_state text NOT NULL DEFAULT 'pending'
    CHECK (review_state IN ('pending','approved','rejected','removed'));

COMMIT;

-- Required before implementation, outside this additive proposal:
-- 1. Strict caller-derived server validation for every JSON key and bounded number/enum.
-- 2. Private-media byte validation, moderation, atomic replacement/removal and object cleanup.
-- 3. Safe public projections for approved store appearance; visitor social reads stay fail-closed.
-- 4. Isolated guest/owner/other-account, storage, reload and second-device authorization tests.
