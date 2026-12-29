-- Throwaway rehearsal structure: the live columns, rules and functions the candidate touches. Never run on the shared database.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text $$;
CREATE TYPE app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TYPE evidence_status AS ENUM ('pending','approved','rejected','flagged','locked');
CREATE TABLE user_roles (user_id uuid, role app_role);
CREATE FUNCTION has_role(_user_id uuid, _role app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
  AS $$ SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE profiles (id uuid PRIMARY KEY, username text);
CREATE TABLE user_suspensions (user_id uuid, active boolean, expires_at timestamptz);
CREATE TABLE moderation_reports (subject_user_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE user_reports (target_type text, target_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE account_investigations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, status text NOT NULL DEFAULT 'active', reason text NOT NULL,
  opened_by uuid, restriction_start timestamptz NOT NULL DEFAULT now(), closed_at timestamptz, closed_by uuid, closing_notes text, earliest_permitted_change_at timestamptz,
  override_by uuid, override_reason text, override_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE FUNCTION security_actor_active() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL $$;
CREATE FUNCTION social_users_unblocked(_u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION security_review_current_collaborator(_s uuid, _u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE bazaar_stores (id uuid PRIMARY KEY, owner_id uuid);
CREATE TABLE bazaar_store_members (store_id uuid, user_id uuid, role text);
CREATE TABLE bazaar_products (id uuid PRIMARY KEY, store_id uuid);
CREATE TABLE bazaar_product_variants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product_id uuid NOT NULL, sku text, options jsonb NOT NULL DEFAULT '{}',
  price_cents integer NOT NULL, compare_at_cents integer, quantity integer NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true);
CREATE TABLE live_streams (id uuid PRIMARY KEY, seller_id uuid NOT NULL, status text NOT NULL DEFAULT 'live', is_private boolean DEFAULT false, ended_at timestamptz, chat_slow_mode_sec integer);
CREATE TABLE scheduled_shows (id uuid PRIMARY KEY, seller_id uuid NOT NULL);
CREATE TABLE auction_queue (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), host_id uuid NOT NULL, stream_id uuid NOT NULL, scheduled_show_id uuid, title text,
  position integer DEFAULT 0, status text NOT NULL DEFAULT 'queued', winner_id uuid, sold_to uuid);
CREATE TABLE queue_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), queue_item_id uuid NOT NULL, buyer_id uuid NOT NULL, status text NOT NULL DEFAULT 'pending');
CREATE TABLE arena_badges (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, badge_key text NOT NULL, earned_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE account_holds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, status text DEFAULT 'active', reason text);
CREATE TABLE buyer_restrictions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, kind text NOT NULL, cents_limit integer, reason text NOT NULL, created_by uuid,
  active boolean NOT NULL DEFAULT true, expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), cleared_at timestamptz, cleared_by uuid);
CREATE TABLE buyer_review_queue (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid NOT NULL, reason text NOT NULL, unpaid_strikes integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending', resolved_by uuid, resolution_notes text, resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE moderation_evidence (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_id uuid, uploaded_by uuid NOT NULL, file_url text NOT NULL, status evidence_status NOT NULL DEFAULT 'pending',
  review_notes text, reviewed_by uuid, reviewed_at timestamptz, locked boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE chat_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid NOT NULL, user_id uuid, username text, content text, is_system boolean DEFAULT false,
  is_announcement boolean DEFAULT false, is_hype boolean DEFAULT false, deleted_at timestamptz, deleted_by uuid, pinned_at timestamptz, pinned_by uuid, safety_flag text,
  reply_to_id uuid, image_path text, audience text NOT NULL DEFAULT 'public', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE stream_chat_settings (stream_id uuid, photos_enabled boolean);
CREATE FUNCTION is_stream_staff(_s uuid, _u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=_s AND s.seller_id=_u) $$;
CREATE FUNCTION comm_chat_restricted(_s uuid, _u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION comm_safety_flag(_c text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE FUNCTION comm_users_blocked(_a uuid, _b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE user_progression (user_id uuid PRIMARY KEY, xp bigint NOT NULL DEFAULT 0, login_streak integer NOT NULL DEFAULT 0, longest_login_streak integer NOT NULL DEFAULT 0,
  last_login_date date, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE xp_events (user_id uuid, amount integer, source text, ref text);
CREATE FUNCTION award_xp(_amount integer, _source text, _ref text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
  AS $$ INSERT INTO xp_events VALUES (auth.uid(), _amount, _source, _ref); UPDATE user_progression SET xp = xp + _amount WHERE user_id = auth.uid() $$;
CREATE FUNCTION reward_bump_quest(_u uuid, _k text, _n integer) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION unlock_achievement(_u uuid, _k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
\ir live/is_user_suspended.sql
\ir live/username_change_eligibility.sql
\ir live/account_investigations_before.sql
\ir live/check_username_change_eligibility.sql
\ir live/bazaar_store_role_in.sql
\ir live/is_bazaar_admin.sql
\ir live/security_review_stream_can_read.sql
\ir live/chat_messages_validate.sql
\ir live/claim_daily_login.sql
CREATE TRIGGER trg_account_investigations_before BEFORE INSERT OR UPDATE ON account_investigations FOR EACH ROW EXECUTE FUNCTION account_investigations_before();
CREATE TRIGGER trg_profiles_username_eligibility BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION check_username_change_eligibility();
CREATE TRIGGER trg_chat_messages_validate BEFORE INSERT ON chat_messages FOR EACH ROW EXECUTE FUNCTION chat_messages_validate();
-- Live access rules (copied from the live database, Dec 29 2026).
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE account_investigations ENABLE ROW LEVEL SECURITY; ALTER TABLE bazaar_product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE auction_queue ENABLE ROW LEVEL SECURITY; ALTER TABLE arena_badges ENABLE ROW LEVEL SECURITY; ALTER TABLE account_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE buyer_restrictions ENABLE ROW LEVEL SECURITY; ALTER TABLE buyer_review_queue ENABLE ROW LEVEL SECURITY; ALTER TABLE moderation_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads own profile" ON profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Admins read profiles" ON profiles FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Admins update profiles" ON profiles FOR UPDATE USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Staff open investigations" ON account_investigations FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Staff read investigations" ON account_investigations FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Staff update investigations" ON account_investigations FOR UPDATE TO authenticated USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner')) WITH CHECK (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner'));
CREATE POLICY "Catalog staff write variants" ON bazaar_product_variants FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM bazaar_products p WHERE p.id = bazaar_product_variants.product_id AND (bazaar_store_role_in(p.store_id, auth.uid(), ARRAY['owner','admin','catalog']) OR is_bazaar_admin(auth.uid()))))
  WITH CHECK (EXISTS (SELECT 1 FROM bazaar_products p WHERE p.id = bazaar_product_variants.product_id AND (bazaar_store_role_in(p.store_id, auth.uid(), ARRAY['owner','admin','catalog']) OR is_bazaar_admin(auth.uid()))));
CREATE POLICY "host can delete queue items" ON auction_queue FOR DELETE USING (auth.uid() = host_id);
CREATE POLICY "host can insert queue items" ON auction_queue FOR INSERT WITH CHECK (auth.uid() = host_id);
CREATE POLICY "host can update queue items" ON auction_queue FOR UPDATE USING (auth.uid() = host_id);
CREATE POLICY "queue viewable by signed-in or host" ON auction_queue FOR SELECT TO authenticated USING (
  (host_id = auth.uid()) OR (winner_id = auth.uid()) OR (sold_to = auth.uid()) OR ((auth.uid() IS NOT NULL) AND (status = ANY (ARRAY['queued'::text, 'running'::text, 'sold'::text, 'finished'::text, 'ended'::text, 'completed'::text]))));
CREATE POLICY "Arena badges visible unless blocked" ON arena_badges FOR SELECT TO anon, authenticated USING (social_users_unblocked(user_id));
CREATE POLICY "Staff view all holds" ON account_holds FOR SELECT TO public USING (
  has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'owner'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) OR has_role(auth.uid(), 'support'::app_role));
CREATE POLICY "Users view own holds" ON account_holds FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "staff write restrictions" ON buyer_restrictions FOR ALL TO authenticated
  USING ((has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner')) AND user_id IS DISTINCT FROM auth.uid())
  WITH CHECK ((has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner')) AND user_id IS DISTINCT FROM auth.uid());
CREATE POLICY "queue admin read" ON buyer_review_queue FOR SELECT USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner') OR has_role(auth.uid(),'moderator'));
CREATE POLICY "queue admin update" ON buyer_review_queue FOR UPDATE USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner') OR has_role(auth.uid(),'moderator'));
CREATE POLICY "Uploader inserts evidence" ON moderation_evidence FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = uploaded_by AND status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_notes IS NULL AND locked = false);
CREATE POLICY "Uploader views own evidence" ON moderation_evidence FOR SELECT USING (auth.uid() = uploaded_by);
CREATE POLICY "Authed users post chat" ON chat_messages FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Chat read" ON chat_messages FOR SELECT USING (true);
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role; GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;
-- People: 01 member, 02 suspended member, 03 host, 04 catalog staff, 05 store owner, 06 viewer, 07 member under review, 08 store administrator,
--         0a administrator under review, 0b Owner, 0c moderator, 0d support, 0e administrator.
INSERT INTO profiles SELECT ('00000000-0000-4000-8000-0000000000' || x)::uuid, 'user' || x FROM unnest(ARRAY['01','02','03','04','05','06','07','08','0a','0b','0c','0d','0e']) x;
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-00000000000a','admin'),('00000000-0000-4000-8000-00000000000b','owner'),
  ('00000000-0000-4000-8000-00000000000c','moderator'),('00000000-0000-4000-8000-00000000000d','support'),('00000000-0000-4000-8000-00000000000e','admin');
INSERT INTO user_suspensions VALUES ('00000000-0000-4000-8000-000000000002', true, NULL);
INSERT INTO account_investigations (id, user_id, reason, opened_by) VALUES
  ('11111111-0000-4000-8000-00000000000a','00000000-0000-4000-8000-00000000000a','review','00000000-0000-4000-8000-00000000000b'),
  ('11111111-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000007','review','00000000-0000-4000-8000-00000000000b');
INSERT INTO bazaar_stores VALUES ('22222222-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005');
INSERT INTO bazaar_store_members VALUES ('22222222-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','catalog'),
  ('22222222-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000008','admin');
INSERT INTO bazaar_products VALUES ('22222222-0000-4000-8000-0000000000aa','22222222-0000-4000-8000-000000000001');
INSERT INTO bazaar_product_variants (id, product_id, price_cents, quantity) VALUES ('22222222-0000-4000-8000-0000000000bb','22222222-0000-4000-8000-0000000000aa',1000,3);
INSERT INTO live_streams (id, seller_id, status, is_private, ended_at, chat_slow_mode_sec) VALUES
  ('33333333-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','live',false,NULL,NULL),   -- host's public live show
  ('33333333-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','live',false,NULL,30),     -- member 01's own show (slow mode)
  ('33333333-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','live',true,NULL,NULL),    -- host's private show
  ('33333333-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000003','ended',false,now(),NULL), -- host's ended show
  ('33333333-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000003','scheduled',false,NULL,NULL);
INSERT INTO scheduled_shows VALUES ('44444444-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003'),('44444444-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001');
INSERT INTO auction_queue (id, host_id, stream_id, status, winner_id, sold_to) VALUES
  ('55555555-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','33333333-0000-4000-8000-000000000001','queued',NULL,NULL),
  ('55555555-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','33333333-0000-4000-8000-000000000002','queued',NULL,NULL),
  ('55555555-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','33333333-0000-4000-8000-000000000003','queued',NULL,NULL),
  ('55555555-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000003','33333333-0000-4000-8000-000000000004','queued',NULL,NULL),
  ('55555555-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000003','33333333-0000-4000-8000-000000000004','sold','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
  ('55555555-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000003','33333333-0000-4000-8000-000000000005','queued',NULL,NULL);
INSERT INTO arena_badges (user_id, badge_key) VALUES ('00000000-0000-4000-8000-000000000001','first'),('00000000-0000-4000-8000-000000000006','first');
INSERT INTO account_holds (user_id, reason) VALUES ('00000000-0000-4000-8000-000000000001','debt');
INSERT INTO buyer_restrictions (id, user_id, kind, reason, created_by) VALUES ('66666666-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','limit','r','00000000-0000-4000-8000-00000000000b');
INSERT INTO buyer_review_queue (id, buyer_id, reason) VALUES ('77777777-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','unpaid');
-- Member 07 has an open offer on the queued item of the host's ended show.
INSERT INTO queue_offers (queue_item_id, buyer_id) VALUES ('55555555-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000007');
