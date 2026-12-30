-- Isolated copy of the live shapes the Security alerts screen uses. Synthetic rows only; no customer data.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator LOGIN NOINHERIT; GRANT anon, authenticated, service_role TO authenticator;
CREATE TABLE profiles (id uuid PRIMARY KEY, username text);
CREATE TABLE user_roles (user_id uuid NOT NULL, role text NOT NULL);
CREATE TABLE security_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, event text NOT NULL, risk_level text NOT NULL DEFAULT 'low' CHECK (risk_level IN ('low','medium','high','critical')),
  details jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')), resolved_by uuid, resolution_note text, resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON security_events (status, created_at DESC); CREATE INDEX ON security_events (user_id);
CREATE TABLE admin_action_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid NOT NULL, action text NOT NULL, target_table text, target_id uuid, subject_user_id uuid, before_state jsonb, after_state jsonb, reason text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE account_security_signals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, kind text, device_hash text, ua_hash text, ip_hash text, network_hash text, country text, lat double precision, lon double precision, created_at timestamptz NOT NULL DEFAULT now());
-- As live: row security on, no browser rule, so only the server's own connection can read or change alerts.
ALTER TABLE security_events ENABLE ROW LEVEL SECURITY; ALTER TABLE admin_action_log ENABLE ROW LEVEL SECURITY; ALTER TABLE account_security_signals ENABLE ROW LEVEL SECURITY; ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role; GRANT SELECT ON security_events, profiles TO anon, authenticated;

INSERT INTO profiles SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'member' || n FROM generate_series(1, 58) n;
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-000000000001', 'owner'), ('00000000-0000-4000-8000-000000000002', 'admin'), ('00000000-0000-4000-8000-000000000003', 'moderator');
-- Same proportions as the live queue: one account with 709 routine alerts and 3 new-country alerts, 55 others sharing 406, 20 closed history records.
INSERT INTO security_events (user_id, event, risk_level, created_at, details)
  SELECT '00000000-0000-4000-8000-000000000001', 'new_device', 'low', '2026-12-01'::timestamptz + n * interval '31 minutes', jsonb_build_object('country', 'US') FROM generate_series(1, 709) n;
INSERT INTO security_events (user_id, event, risk_level, created_at, details)
  SELECT '00000000-0000-4000-8000-000000000001', 'new_device_new_country', 'medium', '2026-12-02'::timestamptz + n * interval '3 days', jsonb_build_object('country', 'BR') FROM generate_series(1, 3) n;
INSERT INTO security_events (user_id, event, risk_level, status, resolved_at, resolution_note, created_at)
  SELECT '00000000-0000-4000-8000-000000000001', 'recognised_browser', 'low', 'resolved', now(), 'Recognised automatically', '2026-12-26'::timestamptz + n * interval '1 hour' FROM generate_series(1, 20) n;
INSERT INTO security_events (user_id, event, risk_level, created_at)
  SELECT ('00000000-0000-4000-8000-' || lpad((4 + n % 55)::text, 12, '0'))::uuid, 'new_device', 'low', '2026-12-03'::timestamptz + n * interval '47 minutes' FROM generate_series(1, 406) n;
