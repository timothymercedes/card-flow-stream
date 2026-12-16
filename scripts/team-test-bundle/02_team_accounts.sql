-- Team test accounts: gives roles to people who have ALREADY signed up in the team test project.
-- For the team test project only. It creates no accounts and no passwords: each person signs up on the test project's
-- own sign-up page first (their own inbox; "name+buyer1@..." style addresses work), then this file gives them a role.
--
-- EDIT THE LIST BELOW, then run the whole file once. It can be run again after adding people.
-- Kinds:  owner (one person) | admin | moderator | support | seller (approved to sell) | buyer
CREATE TEMP TABLE team_fixture (email text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('owner','admin','moderator','support','seller','buyer')));
INSERT INTO team_fixture (email, kind) VALUES
  ('REPLACE-owner@example.com',   'owner'),
  ('REPLACE-admin@example.com',   'admin'),
  ('REPLACE-support@example.com', 'support'),
  ('REPLACE-seller1@example.com', 'seller'),
  ('REPLACE-seller2@example.com', 'seller'),
  ('REPLACE-buyer1@example.com',  'buyer'),
  ('REPLACE-buyer2@example.com',  'buyer');

DO $$
DECLARE r record; uid uuid; n int := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM team_fixture WHERE email ILIKE 'REPLACE-%') THEN
    RAISE EXCEPTION 'Replace every REPLACE-... address with the address that person signed up with (or delete the line).';
  END IF;
  IF (SELECT count(*) FROM team_fixture WHERE kind = 'owner') > 1 THEN RAISE EXCEPTION 'List one owner only.'; END IF;
  FOR r IN SELECT lower(btrim(email)) AS email, kind FROM team_fixture ORDER BY kind, email LOOP
    SELECT id INTO uid FROM auth.users WHERE lower(email) = r.email;
    IF uid IS NULL THEN RAISE EXCEPTION 'No account has signed up with % yet. Sign up first, then run this again.', r.email; END IF;
    IF r.kind IN ('owner','admin','moderator','support') THEN
      INSERT INTO public.user_roles (user_id, role) SELECT uid, r.kind::public.app_role
      WHERE NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = uid AND role = r.kind::public.app_role);
    ELSIF r.kind = 'seller' THEN
      -- Made-up business details (555 numbers never ring; the address is a public building).
      UPDATE public.profiles SET is_seller = true, seller_status = 'approved',
        full_name = coalesce(nullif(full_name, ''), 'Test Seller'), phone = coalesce(nullif(phone, ''), '4155550100'),
        address_line1 = coalesce(nullif(address_line1, ''), '215 Clayton St'), address_city = coalesce(nullif(address_city, ''), 'San Francisco'),
        address_state = coalesce(nullif(address_state, ''), 'CA'), address_zip = coalesce(nullif(address_zip, ''), '94117'),
        address_country = coalesce(nullif(address_country, ''), 'US')
      WHERE id = uid;
      IF NOT FOUND THEN RAISE EXCEPTION 'The account % has no profile yet. Open the test site once while signed in, then run this again.', r.email; END IF;
    ELSE
      UPDATE public.profiles SET full_name = coalesce(nullif(full_name, ''), 'Test Buyer'), phone = coalesce(nullif(phone, ''), '2125550100'),
        address_line1 = coalesce(nullif(address_line1, ''), '1 Centre St'), address_city = coalesce(nullif(address_city, ''), 'New York'),
        address_state = coalesce(nullif(address_state, ''), 'NY'), address_zip = coalesce(nullif(address_zip, ''), '10007'),
        address_country = coalesce(nullif(address_country, ''), 'US')
      WHERE id = uid;
      IF NOT FOUND THEN RAISE EXCEPTION 'The account % has no profile yet. Open the test site once while signed in, then run this again.', r.email; END IF;
    END IF;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'Team accounts prepared: %', n;
END $$;
DROP TABLE team_fixture;
