CREATE TABLE public.restriction_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  restriction_kind text NOT NULL CHECK (restriction_kind IN ('suspension','account_hold','buyer_restriction','listing_block','other')),
  restriction_ref uuid,
  message text NOT NULL CHECK (char_length(message) BETWEEN 20 AND 2000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
  reviewer_id uuid,
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX restriction_appeals_user_idx ON public.restriction_appeals(user_id, created_at DESC);
CREATE INDEX restriction_appeals_status_idx ON public.restriction_appeals(status, created_at);
CREATE UNIQUE INDEX restriction_appeals_one_pending ON public.restriction_appeals(user_id, restriction_kind, coalesce(restriction_ref,'00000000-0000-0000-0000-000000000000'::uuid)) WHERE status = 'pending';
GRANT SELECT, INSERT ON public.restriction_appeals TO authenticated;
GRANT ALL ON public.restriction_appeals TO service_role;
ALTER TABLE public.restriction_appeals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read own appeals" ON public.restriction_appeals FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Members file own pending appeals" ON public.restriction_appeals FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'pending' AND reviewer_id IS NULL AND decision_note IS NULL AND decided_at IS NULL);
CREATE TRIGGER restriction_appeals_updated BEFORE UPDATE ON public.restriction_appeals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.listing_moderation_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  seller_id uuid NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('allow','review','block','unchecked')),
  risk_score integer NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
  categories text[] NOT NULL DEFAULT '{}',
  reasons text,
  model text,
  review_status text NOT NULL DEFAULT 'open' CHECK (review_status IN ('open','approved','rejected','none')),
  reviewer_id uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listing_moderation_checks_listing_idx ON public.listing_moderation_checks(listing_id);
CREATE INDEX listing_moderation_checks_queue_idx ON public.listing_moderation_checks(review_status, created_at DESC);
CREATE INDEX listing_moderation_checks_seller_idx ON public.listing_moderation_checks(seller_id);
GRANT ALL ON public.listing_moderation_checks TO service_role;
ALTER TABLE public.listing_moderation_checks ENABLE ROW LEVEL SECURITY;