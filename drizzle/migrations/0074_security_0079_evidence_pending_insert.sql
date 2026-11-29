DROP POLICY IF EXISTS "Uploader inserts evidence" ON public.moderation_evidence;
CREATE POLICY "Uploader inserts evidence" ON public.moderation_evidence
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = uploaded_by
    AND status = 'pending'::public.evidence_status
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND review_notes IS NULL
    AND locked = false
  );