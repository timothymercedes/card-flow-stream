\set S1 '''00000000-0000-4000-8000-000000000051'''
\set S2 '''00000000-0000-4000-8000-000000000052'''
\set B  '''00000000-0000-4000-8000-000000000061'''
\set X  '''00000000-0000-4000-8000-000000000062'''
\set O1 '''10000000-0000-4000-8000-000000000001'''
\set O2 '''10000000-0000-4000-8000-000000000002'''
\set O3 '''10000000-0000-4000-8000-000000000003'''
\set O4 '''10000000-0000-4000-8000-000000000004'''
CREATE FUNCTION rec(_o uuid, _s uuid, _kind text, _src text, _sha text, _at timestamptz DEFAULT now()) RETURNS jsonb LANGUAGE sql AS $$
  SELECT live_evidence_record(_o, _s, _kind, _src, _s::text || '/' || _o::text || '/' || _sha || CASE WHEN _kind = 'photo' THEN '.jpg' ELSE '.mp4' END,
    CASE WHEN _kind = 'photo' THEN 'image/jpeg' ELSE 'video/mp4' END, 1000, rpad(_sha, 64, '0'), _at, CASE WHEN _kind = 'video' THEN 4500 END, '{}') $$;
CREATE FUNCTION vid(_o uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM live_sale_evidence WHERE order_id = _o AND kind = 'video' $$;
CREATE FUNCTION uid(_n int) RETURNS text LANGUAGE sql AS $$ SELECT '00000000-0000-4000-8000-0000000000' || _n $$;
CREATE FUNCTION ord(_n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('10000000-0000-4000-8000-00000000000' || _n)::uuid $$;

CREATE TABLE res (k text PRIMARY KEY, v jsonb); GRANT ALL ON res TO authenticated;
CREATE FUNCTION keep(_k text, _v anyelement) RETURNS void LANGUAGE sql AS $$ INSERT INTO res VALUES (_k, to_jsonb(_v)) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v $$;
CREATE FUNCTION got(_k text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v FROM res WHERE k = _k $$;
\echo == capture and verification ==
SELECT keep('E1', rec(:O1, :S1, 'photo', 'manual_f8', 'a1'));
SELECT t('E1 a manual photo for the seller''s own live sale is stored, verified and classified', got('E1')->>'status' = 'verified'
  AND (SELECT capture_source = 'manual_f8' AND verified_at IS NOT NULL FROM live_sale_evidence WHERE order_id = :O1 AND kind = 'photo'));
SELECT keep('E2', rec(:O1, :S1, 'photo', 'auto_backup', 'a2'));
SELECT t('E2 the automatic backup is kept as its own, separately labelled photo', (got('E2')->>'ok')::boolean
  AND (SELECT count(*) = 2 AND count(DISTINCT capture_source) = 2 FROM live_sale_evidence WHERE order_id = :O1 AND kind = 'photo'));
SELECT t('E3 the same picture can never be attached to a second order', rec(:O2, :S1, 'photo', 'manual_touch', 'a1')->>'reason' = 'evidence_reused'
  AND NOT EXISTS (SELECT 1 FROM live_sale_evidence WHERE order_id = :O2));
SELECT keep('E4', rec(:O1, :S1, 'photo', 'manual_f8', 'a1'));
SELECT t('E4 sending the same file again for the same order does not duplicate it', (got('E4')->>'duplicate')::boolean
  AND (SELECT count(*) = 2 FROM live_sale_evidence WHERE order_id = :O1));
SELECT t('E5 a seller cannot attach evidence to another seller''s order', rec(:O3, :S1, 'photo', 'manual_voice', 'b1')->>'reason' = 'not_order_seller');
SELECT t('E6 evidence is refused when the file location names a different order', live_evidence_record(:O2, :S1, 'photo', 'manual_voice',
  '00000000-0000-4000-8000-000000000051/10000000-0000-4000-8000-000000000001/x.jpg', 'image/jpeg', 10, rpad('b2', 64, '0'), now(), NULL, '{}')->>'reason' = 'path_mismatch');
SELECT t('E7 a Marketplace order (not a live sale) cannot take live evidence', rec(:O4, :S1, 'photo', 'manual_f8', 'b3')->>'reason' = 'not_live_sale');
SELECT t('E8 a picture taken long before the sale is refused', rec(:O2, :S1, 'photo', 'manual_f8', 'b4', now() - interval '2 hours')->>'reason' = 'captured_outside_sale');
SELECT keep('E9', rec(:O1, :S1, 'video', 'auto_clip', 'c1'));
SELECT t('E9 a video is only "stored" until its playback check passes', got('E9')->>'status' = 'stored'
  AND (SELECT video_status = 'pending' AND photo_status = 'verified' FROM live_sale_evidence_orders WHERE order_id = :O1));
SELECT t('E10 the playback check fails when the played bytes differ from the stored bytes', live_evidence_confirm_playback(vid(:O1), :S1, rpad('ff', 64, '0'), '{}')->>'reason' = 'bytes_differ');
SELECT t('E11 another seller cannot confirm this video', live_evidence_confirm_playback(vid(:O1), :S2, rpad('c1', 64, '0'), '{}')->>'ok' = 'false');
SELECT keep('E12', live_evidence_confirm_playback(vid(:O1), :S1, rpad('c1', 64, '0'), '{}'));
SELECT t('E12 after a matching playback check the video is verified', got('E12')->>'status' = 'verified'
  AND (SELECT video_status = 'verified' FROM live_sale_evidence_orders WHERE order_id = :O1));
SELECT t('E13 only one video per order', rec(:O1, :S1, 'video', 'auto_clip', 'c2')->>'reason' = 'limit_reached');
SELECT t('E14 a photo source cannot be recorded as a video', denied($$SELECT rec('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000051','video','manual_f8','c3')$$, 'live_sale_evidence_kind_source'));
SELECT live_evidence_fail(:O2, :S1, 'photo', 'manual_f8', 'camera unavailable', false);
SELECT t('E15 one failed attempt does not yet mark the order missing', (SELECT photo_status = 'pending' FROM live_sale_evidence_orders WHERE order_id = :O2));
SELECT live_evidence_fail(:O2, :S1, 'photo', 'auto_backup', 'camera unavailable', true);
SELECT live_evidence_fail(:O2, :S1, 'video', 'auto_clip', 'recorder stopped', true);
SELECT t('E16 when manual and backup both fail the order is marked missing; nothing is substituted', (SELECT photo_status = 'missing' AND video_status = 'failed' FROM live_sale_evidence_orders WHERE order_id = :O2)
  AND NOT EXISTS (SELECT 1 FROM live_sale_evidence WHERE order_id = :O2 AND status <> 'failed'));
SELECT t('E17 a failure report from someone who is not the seller is ignored', live_evidence_fail(:O1, :S2, 'photo', 'manual_f8', 'x', true)->>'ok' = 'false'
  AND (SELECT photo_status = 'verified' FROM live_sale_evidence_orders WHERE order_id = :O1));

\echo == who may see evidence ==
SELECT t('V1 buyer, seller and staff are recognised; a stranger, another seller and a guest are not',
  live_evidence_viewer_role(:O1, :B) = 'buyer' AND live_evidence_viewer_role(:O1, :S1) = 'seller' AND live_evidence_viewer_role(:O1, uid(74)::uuid) = 'staff'
  AND live_evidence_viewer_role(:O1, :X) IS NULL AND live_evidence_viewer_role(:O1, :S2) IS NULL AND live_evidence_viewer_role(:O1, NULL) IS NULL);
SET ROLE authenticated; SELECT as_user(uid(61));
SELECT t('V2 a signed-in buyer cannot read evidence tables directly', denied('SELECT 1 FROM live_sale_evidence', 'permission denied') AND denied('SELECT 1 FROM live_sale_evidence_orders', 'permission denied')
  AND denied('SELECT 1 FROM live_sale_evidence_audit', 'permission denied') AND denied('SELECT 1 FROM live_sale_video_deletion_requests', 'permission denied'));
SELECT t('V3 a signed-in member cannot call the server-only evidence functions', denied($$SELECT live_evidence_record(NULL,NULL,'photo','manual_f8','x','x',1,'x',now(),NULL,'{}')$$, 'permission denied')
  AND denied('SELECT live_evidence_claim_video_deletion(gen_random_uuid(), ''retention'', NULL)', 'permission denied') AND denied('SELECT live_evidence_sweep_missing()', 'permission denied'));
SELECT t('V4 a buyer cannot place holds or request deletion', denied($$SELECT live_evidence_place_hold('10000000-0000-4000-8000-000000000001','legal_hold','because I want to')$$, 'owner or admin required')
  AND denied($$SELECT live_evidence_request_video_deletion('10000000-0000-4000-8000-000000000001','because I would like it removed')$$, 'owner or admin required'));
SELECT as_user(uid(74));
SELECT t('V5 a moderator cannot request or approve deletion', denied($$SELECT live_evidence_request_video_deletion('10000000-0000-4000-8000-000000000001','because I would like it removed')$$, 'owner or admin required'));
SELECT as_user(uid(51));
INSERT INTO live_capture_settings (seller_id, capture_phrase) VALUES (uid(51)::uuid, 'snap the card');
UPDATE live_capture_settings SET capture_phrase = 'photo time' WHERE seller_id = uid(51)::uuid;
SELECT t('P1 a seller saves and changes their own capture phrase', (SELECT capture_phrase = 'photo time' FROM live_capture_settings));
SELECT t('P2 a seller cannot write another seller''s phrase', denied($$INSERT INTO live_capture_settings (seller_id) VALUES ('00000000-0000-4000-8000-000000000052')$$, 'row-level security'));
SELECT t('P3 an unusable phrase is refused', denied($$UPDATE live_capture_settings SET capture_phrase = 'go' WHERE seller_id = auth.uid()$$, 'live_capture_phrase_shape'));
SELECT as_user(uid(52));
SELECT t('P4 another seller cannot see the phrase', NOT EXISTS (SELECT 1 FROM live_capture_settings));
RESET ROLE; SET ROLE anon; SELECT as_user('');
SELECT t('V6 a guest can read nothing', denied('SELECT 1 FROM live_sale_evidence', 'permission denied') AND denied('SELECT 1 FROM live_capture_settings', 'permission denied'));
RESET ROLE;

\echo == five-day video retention ==
-- 05 delivered 6 days ago by carrier, 06 buyer-confirmed 6 days ago, 07 delivered 2 days ago, 08 only dropped off / shipped / marked delivered by a non-carrier source, 09 delivered 6 days ago with case history
SELECT rec(ord(n), :S1, 'video', 'auto_clip', 'd' || n) FROM generate_series(5, 9) n;
SELECT live_evidence_confirm_playback(vid(ord(n)), :S1, rpad('d' || n, 64, '0'), '{}') FROM generate_series(5, 9) n;
SELECT rec(ord(5), :S1, 'photo', 'manual_touch', 'e5');
UPDATE orders SET carrier_delivered_at = now() - interval '6 days' WHERE id IN (ord(5), ord(9));
UPDATE orders SET buyer_received_at = now() - interval '6 days' WHERE id = ord(6);
UPDATE orders SET carrier_delivered_at = now() - interval '2 days' WHERE id = ord(7);
UPDATE orders SET shipped_at = now() - interval '30 days', dropoff_scanned_at = now() - interval '30 days', label_purchased_at = now() - interval '30 days', delivered_at = now() - interval '30 days', status = 'delivered' WHERE id = ord(8);
INSERT INTO moderation_reports (id, subject_type, subject_ref_id, status) VALUES ('40000000-0000-4000-8000-000000000001', 'order', ord(9), 'dismissed');
SELECT t('R1 only carrier-delivered or buyer-confirmed orders older than five days are due', (SELECT array_agg(e.order_id ORDER BY e.order_id) = ARRAY[ord(5), ord(6)]
  FROM live_evidence_retention_candidates(50) c JOIN live_sale_evidence e ON e.id = c.evidence_id));
SELECT t('R2 a video delivered two days ago is refused', live_evidence_claim_video_deletion(vid(ord(7)), 'retention', NULL)->>'reason' = 'retention_not_elapsed');
SELECT t('R3 label creation, drop-off, shipping or a non-carrier delivered mark never starts the countdown', live_evidence_claim_video_deletion(vid(ord(8)), 'retention', NULL)->>'reason' = 'delivery_not_confirmed');
SELECT t('R4 a dismissed report still blocks automatic deletion', live_evidence_claim_video_deletion(vid(ord(9)), 'retention', NULL)->>'reason' = 'case_history_requires_approval');
SELECT t('R5 a photo can never be deleted by the worker', live_evidence_claim_video_deletion((SELECT id FROM live_sale_evidence WHERE order_id = ord(5) AND kind = 'photo'), 'retention', NULL)->>'reason' = 'only_video_can_be_deleted');
SELECT t('R6 a due video passes the worker check and reports its file', live_evidence_claim_video_deletion(vid(ord(5)), 'retention', NULL)->>'path' LIKE '%/d5.mp4');
INSERT INTO disputes (id, order_id) VALUES ('50000000-0000-4000-8000-000000000001', ord(5));
SELECT keep('R7', live_evidence_claim_video_deletion(vid(ord(5)), 'retention', NULL));
SELECT keep('R7b', live_evidence_finish_video_deletion(vid(ord(5))));
SELECT t('R7 a dispute opened before the bytes are removed stops the deletion and restores the video', got('R7')->>'reason' = 'case_history_requires_approval'
  AND (SELECT status = 'verified' FROM live_sale_evidence WHERE id = vid(ord(5))) AND got('R7b')->>'ok' = 'false');
SELECT live_evidence_claim_video_deletion(vid(ord(6)), 'retention', NULL);
SELECT live_evidence_finish_video_deletion(vid(ord(6)));
SELECT t('R8 after deletion only the video is marked deleted; the record stays', (SELECT status = 'deleted' AND deleted_at IS NOT NULL AND deletion_mode = 'retention' FROM live_sale_evidence WHERE id = vid(ord(6)))
  AND (SELECT video_status = 'deleted' FROM live_sale_evidence_orders WHERE order_id = ord(6)));

\echo == historical cases: two-person approval ==
SET ROLE authenticated; SELECT as_user(uid(71));
SELECT t('D1 deletion cannot be requested while a case is open', denied(format('SELECT live_evidence_request_video_deletion(%L, %L)', ord(5), 'The dispute is over and storage is needed.'), 'formally closed'));
SELECT t('D2 an order with no case history follows the normal schedule, not a request', denied(format('SELECT live_evidence_request_video_deletion(%L, %L)', ord(7), 'Please remove this video early for the seller.'), 'no case history'));
SELECT t('D3 a justification is required', denied(format('SELECT live_evidence_request_video_deletion(%L, %L)', ord(9), 'short'), 'justification'));
CREATE TEMP TABLE req AS SELECT live_evidence_request_video_deletion(ord(9), 'Report was dismissed in March; retention period has passed.') AS id; GRANT SELECT ON req TO authenticated;
RESET ROLE;
SELECT t('D4 the request records who asked, why and which cases were reviewed', (SELECT requested_by = uid(71)::uuid AND case_references->0->>'id' = '40000000-0000-4000-8000-000000000001' AND status = 'pending' FROM live_sale_video_deletion_requests r, req WHERE r.id = req.id));
SET ROLE authenticated;
SELECT t('D5 the requester cannot approve their own request', denied(format('SELECT live_evidence_approve_video_deletion(%L, %L)', (SELECT id FROM req), 'I reviewed my own request and agree.'), 'your own'));
SELECT as_user(uid(74));
SELECT t('D6 a moderator cannot approve', denied(format('SELECT live_evidence_approve_video_deletion(%L, %L)', (SELECT id FROM req), 'Looks fine to me, please go ahead.'), 'owner or admin required'));
SELECT as_user(uid(72));
SELECT t('D7 the first approval alone does not approve the request', live_evidence_approve_video_deletion((SELECT id FROM req), 'Reviewed the dismissed report; nothing outstanding.') = 'pending');
SELECT t('D8 the same person cannot give the second approval', denied(format('SELECT live_evidence_approve_video_deletion(%L, %L)', (SELECT id FROM req), 'Approving a second time myself.'), 'different person'));
RESET ROLE;
SELECT t('D9 the worker refuses a request that has only one approval', live_evidence_claim_video_deletion(vid(ord(9)), 'approved_request', (SELECT id FROM req))->>'reason' = 'no_valid_approval'
  AND (SELECT status = 'verified' FROM live_sale_evidence WHERE id = vid(ord(9))));
SET ROLE authenticated; SELECT as_user(uid(73));
SELECT keep('D10', live_evidence_approve_video_deletion((SELECT id FROM req), 'Owner review: case closed, no legal hold, approve.'));
RESET ROLE;
SELECT t('D10 a second, different person completes the approval', got('D10') = '"approved"'
  AND (SELECT first_approver = uid(72)::uuid AND second_approver = uid(73)::uuid AND first_approved_at IS NOT NULL AND second_approved_at IS NOT NULL
        AND length(first_justification) > 20 AND length(second_justification) > 20 FROM live_sale_video_deletion_requests r, req WHERE r.id = req.id));
SET ROLE authenticated;
SELECT keep('H', live_evidence_place_hold(ord(9), 'legal_hold', 'Subpoena received for this sale.'));
RESET ROLE;
SELECT keep('D11', live_evidence_claim_video_deletion(vid(ord(9)), 'approved_request', (SELECT id FROM req)));
SELECT t('D11 a legal hold placed after approval stops the worker and cancels the request', got('D11')->>'reason' IN ('case_open', 'new_case_since_approval')
  AND (SELECT status = 'cancelled_new_case' FROM live_sale_video_deletion_requests r, req WHERE r.id = req.id) AND (SELECT status = 'verified' FROM live_sale_evidence WHERE id = vid(ord(9))));
SET ROLE authenticated; SELECT as_user(uid(73));
SELECT live_evidence_release_hold((got('H')#>>'{}')::uuid, 'Counsel confirmed the matter is closed.');
SELECT as_user(uid(71));
CREATE TEMP TABLE req2 AS SELECT live_evidence_request_video_deletion(ord(9), 'Report dismissed and legal hold released by counsel.') AS id; GRANT SELECT ON req2 TO authenticated;
RESET ROLE;
SELECT t('D12 a released hold still counts as case history on the new request', (SELECT jsonb_array_length(case_references) = 2 FROM live_sale_video_deletion_requests r, req2 WHERE r.id = req2.id));
SET ROLE authenticated;
SELECT as_user(uid(72)); SELECT live_evidence_approve_video_deletion((SELECT id FROM req2), 'Reviewed both cases; both are closed.');
SELECT as_user(uid(73)); SELECT live_evidence_approve_video_deletion((SELECT id FROM req2), 'Owner review complete; approve deletion of video only.');
RESET ROLE;
DELETE FROM user_roles WHERE user_id = uid(72)::uuid;
SELECT t('D13 the worker refuses when an approver is no longer authorized', live_evidence_claim_video_deletion(vid(ord(9)), 'approved_request', (SELECT id FROM req2))->>'reason' = 'approver_no_longer_authorized');
INSERT INTO user_roles VALUES (uid(72)::uuid, 'admin');
SET ROLE authenticated; SELECT as_user(uid(73));
CREATE TEMP TABLE req3 AS SELECT live_evidence_request_video_deletion(ord(9), 'Third request after the approver check was repaired.') AS id; GRANT SELECT ON req3 TO authenticated;
SELECT as_user(uid(71)); SELECT live_evidence_approve_video_deletion((SELECT id FROM req3), 'Reviewed both closed cases; nothing outstanding.');
SELECT as_user(uid(72)); SELECT live_evidence_approve_video_deletion((SELECT id FROM req3), 'Second review complete; approve video removal.');
RESET ROLE;
SELECT keep('D14', live_evidence_claim_video_deletion(vid(ord(9)), 'approved_request', (SELECT id FROM req3)));
SELECT keep('D14b', live_evidence_finish_video_deletion(vid(ord(9))));
SELECT t('D14 with two independent approvals and every case closed the worker may delete the video', (got('D14')->>'ok')::boolean AND (got('D14b')->>'ok')::boolean
  AND (SELECT status = 'executed' FROM live_sale_video_deletion_requests r, req3 WHERE r.id = req3.id)
  AND (SELECT status = 'deleted' AND deletion_mode = 'approved_request' FROM live_sale_evidence WHERE id = vid(ord(9))));
SELECT t('D15 the database itself refuses a request row whose approver is the requester', denied(format('UPDATE live_sale_video_deletion_requests SET first_approver = requested_by WHERE id = %L', (SELECT id FROM req)), 'deletion_three_people'));

\echo == missing evidence, audit, nothing else touched ==
SELECT t('M1 the missing-evidence sweep does nothing until it is switched on', live_evidence_sweep_missing() = 0 AND NOT EXISTS (SELECT 1 FROM notifications));
UPDATE orders SET created_at = now() - interval '1 hour' WHERE id = :O3;
UPDATE live_sale_evidence_config SET missing_sweep_from = now() - interval '2 hours';
SELECT keep('M2', live_evidence_sweep_missing());
SELECT keep('M2b', live_evidence_sweep_missing());
SELECT t('M2 once on, a live sale with no evidence is flagged and each owner/admin is told once', (got('M2')::text)::int >= 1
  AND (SELECT photo_status = 'missing' AND video_status = 'missing' AND staff_notified_at IS NOT NULL FROM live_sale_evidence_orders WHERE order_id = :O3)
  AND (SELECT count(*) = 3 FROM notifications WHERE type = 'evidence_missing') AND got('M2b')::text = '0');
SELECT t('M3 the Marketplace order was never flagged', NOT EXISTS (SELECT 1 FROM live_sale_evidence_orders WHERE order_id = :O4));
SELECT t('A1 audit entries cannot be changed or removed', denied('UPDATE live_sale_evidence_audit SET action = ''x''', 'permanent') AND denied('DELETE FROM live_sale_evidence_audit', 'permanent')
  AND (SELECT count(*) > 15 FROM live_sale_evidence_audit));
SELECT t('A2 every approval left an audit entry naming the approver', (SELECT count(DISTINCT actor_id) = 3 FROM live_sale_evidence_audit WHERE action = 'deletion_approval'));
SELECT t('F1 no order amount, shipping, tax, commission or payout value changed', NOT EXISTS (
  SELECT 1 FROM orders o JOIN orders_before b USING (id) WHERE (o.amount, o.shipping_amount, o.tax_cents, o.commission_amount, o.seller_payout_amount, o.payment_status)
    IS DISTINCT FROM (b.amount, b.shipping_amount, b.tax_cents, b.commission_amount, b.seller_payout_amount, b.payment_status)) AND (SELECT count(*) = 9 FROM orders));
SELECT t('F2 photos and their records survive every video deletion', (SELECT count(*) = 3 FROM live_sale_evidence WHERE kind = 'photo' AND status = 'verified'));
