-- Structure-only local contracts. These helpers model the live access boundary;
-- exact live helper/trigger comparison remains a required pre-application check.
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE TABLE profiles(id uuid PRIMARY KEY,username text,avatar_url text,active boolean DEFAULT true);
CREATE TABLE blocks(owner_id uuid,target_id uuid);
CREATE TABLE notification_preferences(user_id uuid PRIMARY KEY,enabled boolean DEFAULT true);
CREATE TABLE notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,sender_id uuid,type text,body text,link text,created_at timestamptz DEFAULT now());
CREATE TABLE follows(follower_id uuid,followee_id uuid);
CREATE TABLE live_streams(id uuid PRIMARY KEY,seller_id uuid,status text,ko_active boolean DEFAULT false,ko_destinations jsonb,ko_message text,ko_started_at timestamptz,ends_at timestamptz,current_bidder_id uuid,winner_id uuid,current_bid numeric,winning_bid numeric,is_private boolean DEFAULT false,started_at timestamptz DEFAULT now());
CREATE FUNCTION security_actor_active() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT EXISTS(SELECT 1 FROM profiles WHERE id=auth.uid() AND active)$$;
CREATE FUNCTION public_profiles_by_ids(_ids uuid[]) RETURNS TABLE(id uuid,username text,avatar_url text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT p.id,p.username,p.avatar_url FROM profiles p WHERE p.id=ANY(_ids) AND p.active AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=p.id AND b.target_id=auth.uid()) OR (b.target_id=p.id AND b.owner_id=auth.uid()))$$;
CREATE FUNCTION security_review_stream_can_read(_stream uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT EXISTS(SELECT 1 FROM live_streams WHERE id=_stream AND NOT is_private)$$;
CREATE FUNCTION notify_user(_user_id uuid,_type text,_category text,_body text,_link text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$DECLARE result uuid; BEGIN IF NOT EXISTS(SELECT 1 FROM notification_preferences WHERE user_id=_user_id AND enabled) THEN RETURN NULL; END IF; INSERT INTO notifications(user_id,type,body,link) VALUES(_user_id,_type,_body,_link) RETURNING id INTO result; RETURN result; END$$;
GRANT USAGE ON SCHEMA public,auth TO authenticated,anon;
INSERT INTO profiles(id,username) VALUES ('00000000-0000-0000-0000-000000000001','Host'),('00000000-0000-0000-0000-000000000002','Timmy'),('00000000-0000-0000-0000-000000000003','Other');
INSERT INTO notification_preferences(user_id) SELECT id FROM profiles;
INSERT INTO live_streams(id,seller_id,status) VALUES ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','live');
CREATE TABLE checks(name text,ok boolean);
CREATE FUNCTION refused(q text,expected text) RETURNS boolean LANGUAGE plpgsql AS $$BEGIN EXECUTE q; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM=expected; END $$;

CREATE FUNCTION social_users_unblocked(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner_id=_user AND b.target_id=auth.uid()) OR (b.target_id=_user AND b.owner_id=auth.uid()))$$;
CREATE FUNCTION account_is_deactivated(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT NOT EXISTS(SELECT 1 FROM profiles WHERE id=_user AND active)$$;
