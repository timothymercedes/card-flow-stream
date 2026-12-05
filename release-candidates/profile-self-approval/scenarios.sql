\set M '''00000000-0000-0000-0000-0000000000c1'''
\set O '''00000000-0000-0000-0000-0000000000c2'''
\set ADM '''00000000-0000-0000-0000-0000000000c3'''
SET client_min_messages = notice;
\echo == A member trying to promote their own account ==
\i attack.sql
SELECT expect((peek(:M)).seller_status = 'none', 'cannot approve themselves as a seller');
SELECT expect((peek(:M)).verification_status = 'none' AND (peek(:M)).id_status IS NULL AND NOT coalesce((peek(:M)).live_verified,false), 'cannot mark themselves verified');
SELECT expect((peek(:M)).stripe_account_id IS NULL AND NOT coalesce((peek(:M)).stripe_payouts_enabled,false) AND NOT coalesce((peek(:M)).stripe_charges_enabled,false), 'cannot attach or enable a payout account');
SELECT expect((peek(:M)).balance_cents = 0, 'cannot change their balance');
SELECT expect((peek(:M)).payout_hold AND (peek(:M)).risk_flag AND (peek(:M)).unpaid_strikes = 2 AND (peek(:M)).selling_restricted_until IS NOT NULL, 'cannot lift their own payout hold, risk flag, strikes or selling restriction');
SELECT expect(NOT coalesce((peek(:M)).is_demo,false) AND (peek(:M)).public_id = 'PUB1' AND coalesce((peek(:M)).creator_tier,'') <> 'partner', 'cannot change demo flag, public id or creator tier');
SELECT expect(coalesce((peek(:M)).streaming_badge,'') <> 'gold' AND coalesce((peek(:M)).total_stream_minutes,0) = 0 AND coalesce((peek(:M)).current_streak,0) = 0, 'cannot fake badges, stream minutes or streaks');
SELECT expect(NOT coalesce((peek(:M)).tos_accepted,false) AND (peek(:M)).agreements_version IS NULL AND (peek(:M)).seller_agreement_version IS NULL, 'cannot write agreement records directly');
\echo == Everything the app saves from the browser still works ==
UPDATE profiles SET full_name='Test Member', bio='hello', avatar_url='https://x/a.png', preferred_language='es', timezone='America/New_York', interests=ARRAY['sports'], onboarding_completed=true,
  pwe_enabled=true, shipping_cap=5, shop_name='My Shop', username='member2', a11y_settings='{}', notify_quiet_start=22 WHERE id=:M;
SELECT expect((peek(:M)).full_name='Test Member' AND (peek(:M)).bio='hello' AND (peek(:M)).preferred_language='es' AND (peek(:M)).onboarding_completed AND (peek(:M)).shop_name='My Shop' AND (peek(:M)).username='member2' AND (peek(:M)).shipping_cap=5, 'name, bio, picture, language, interests, shop name, username and shipping settings save');
UPDATE profiles SET buyer_verified=true WHERE id=:M;
SELECT expect(NOT coalesce((peek(:M)).buyer_verified,false), 'buyer check stays off while phone and address are missing');
UPDATE profiles SET phone='555', address_line1='1 Main', address_city='Town', address_zip='10001' WHERE id=:M; UPDATE profiles SET buyer_verified=true WHERE id=:M;
SELECT expect((peek(:M)).buyer_verified, 'buyer check switches on once name, phone and address are filled in');
UPDATE profiles SET buyer_verified=false, is_seller=true WHERE id=:M;
SELECT expect((peek(:M)).buyer_verified AND (peek(:M)).is_seller, 'member can start selling (is_seller on); buyer check cannot be switched back off');
UPDATE profiles SET is_seller=false WHERE id=:M; SELECT expect((peek(:M)).is_seller, 'is_seller cannot be switched off directly');
UPDATE profiles SET phone_verified=true, phone_verified_at=now() WHERE id=:M; SELECT expect((peek(:M)).phone_verified, 'phone confirmation still saves (self-declared, as today)');
UPDATE profiles SET full_name='x' WHERE id=:O; SELECT expect((peek(:O)).full_name IS NULL, 'still cannot edit another member''s row');
\echo == Trusted paths ==
SELECT trusted_action(:M);
SELECT expect((peek(:M)).seller_status='pending' AND (peek(:M)).verification_status='pending' AND (peek(:M)).current_streak=1, 'the app''s approved database actions still update protected fields');
SELECT as_service(); UPDATE profiles SET stripe_onboarding_status='complete', balance_cents=1234, seller_status='approved' WHERE id=:M;
SELECT expect((peek(:M)).stripe_onboarding_status='complete' AND (peek(:M)).balance_cents=1234 AND (peek(:M)).seller_status='approved', 'the server (service role) still updates protected fields');
SELECT as_user(:ADM); UPDATE profiles SET live_verified=true, verification_status='approved' WHERE id=:M;
SELECT expect((peek(:M)).live_verified AND (peek(:M)).verification_status='approved', 'an admin still updates protected fields from the admin screens');
SELECT as_admin();
