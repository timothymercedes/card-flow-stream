-- Production-shaped stubs: same names, signatures, SECURITY DEFINER and starting grants.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TYPE audit_event_type AS ENUM ('order_cancelled'); CREATE TYPE audit_severity AS ENUM ('info');
CREATE TABLE payout_locks(order_id uuid, reason text, released_at timestamptz);
CREATE TABLE notifications(user_id uuid, type text, body text, link text);
CREATE TABLE account_audit_log(subject_user_id uuid, summary text);
CREATE TABLE buyer_risk_signals(user_id uuid, kind text);
CREATE TABLE orders(id uuid primary key, status text);
ALTER TABLE orders ENABLE ROW LEVEL SECURITY; CREATE POLICY o ON orders FOR ALL TO authenticated USING (true) WITH CHECK (true);
GRANT SELECT, UPDATE ON orders TO authenticated;
CREATE FUNCTION release_order_funds(_order_id uuid, _reason text DEFAULT NULL) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$DECLARE _n int; BEGIN UPDATE payout_locks SET released_at=now() WHERE order_id=_order_id AND released_at IS NULL; GET DIAGNOSTICS _n=ROW_COUNT; RETURN _n; END$$;
CREATE FUNCTION notify_user(_user_id uuid,_type text,_category text,_body text,_link text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$BEGIN INSERT INTO notifications VALUES(_user_id,_type,_body,_link); RETURN _user_id; END$$;
CREATE FUNCTION log_account_event(_subject_user_id uuid,_event_type audit_event_type,_summary text,_severity audit_severity DEFAULT 'info',_details jsonb DEFAULT '{}',_actor_user_id uuid DEFAULT NULL,_order_id uuid DEFAULT NULL,_stream_id uuid DEFAULT NULL,_payment_intent_id text DEFAULT NULL,_dispute_id uuid DEFAULT NULL,_payout_id uuid DEFAULT NULL,_report_id uuid DEFAULT NULL,_evidence_id uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$BEGIN INSERT INTO account_audit_log VALUES(_subject_user_id,_summary); RETURN _subject_user_id; END$$;
CREATE FUNCTION record_buyer_risk_signal(_user_id uuid,_kind text,_ref_table text DEFAULT NULL,_ref_id uuid DEFAULT NULL,_seller_id uuid DEFAULT NULL,_metadata jsonb DEFAULT '{}') RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$BEGIN INSERT INTO buyer_risk_signals VALUES(_user_id,_kind); RETURN 1; END$$;
CREATE FUNCTION refresh_seller_shipping_analytics() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$SELECT$$;
REVOKE EXECUTE ON FUNCTION notify_user(uuid,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
-- An in-database caller like the live ones: a SECURITY DEFINER trigger fired by a member's own write.
CREATE FUNCTION track_order_cancellation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$BEGIN PERFORM log_account_event(NEW.id,'order_cancelled','cancelled'); PERFORM notify_user(NEW.id,'t','c','b','/x'); PERFORM release_order_funds(NEW.id); RETURN NEW; END$$;
CREATE TRIGGER t AFTER UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION track_order_cancellation();
INSERT INTO orders VALUES ('00000000-0000-0000-0000-000000000001','pending');
INSERT INTO payout_locks VALUES ('00000000-0000-0000-0000-000000000001','refund_pending',NULL);
