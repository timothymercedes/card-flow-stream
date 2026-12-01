-- Removes only what the Live Sale evidence migration added. Orders, payments and every other record stay as they are.
DROP FUNCTION IF EXISTS public.live_evidence_reject_video_deletion(uuid, text), public.live_evidence_approve_video_deletion(uuid, text),
  public.live_evidence_request_video_deletion(uuid, text), public.live_evidence_release_hold(uuid, text), public.live_evidence_place_hold(uuid, text, text),
  public.live_evidence_finish_video_deletion(uuid), public.live_evidence_claim_video_deletion(uuid, text, uuid), public.live_evidence_retention_candidates(integer),
  public.live_evidence_sweep_missing(), public.live_evidence_viewer_role(uuid, uuid), public.live_evidence_fail(uuid, uuid, text, text, text, boolean),
  public.live_evidence_confirm_playback(uuid, uuid, text, text[]), public.live_evidence_record(uuid, uuid, text, text, text, text, integer, text, timestamptz, integer, text[]),
  public.live_evidence_refresh_summary(uuid), public.live_evidence_delivery_confirmed_at(uuid), public.live_evidence_cases(uuid), public.live_evidence_is_approver(uuid);
DROP TABLE IF EXISTS public.live_sale_evidence_config, public.live_sale_evidence_audit, public.live_sale_video_deletion_requests,
  public.live_sale_evidence_holds, public.live_sale_evidence_orders, public.live_sale_evidence, public.live_capture_settings;
DROP FUNCTION IF EXISTS public.live_evidence_audit_is_permanent();
