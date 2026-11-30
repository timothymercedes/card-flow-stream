CREATE TABLE public.platform_accounts (key text PRIMARY KEY, user_id uuid NOT NULL);
GRANT ALL ON public.platform_accounts TO service_role;
ALTER TABLE public.platform_accounts ENABLE ROW LEVEL SECURITY;
INSERT INTO public.platform_accounts (key, user_id) VALUES ('official', '1cb32c7a-0aa7-427d-9592-3aabcc34953e');

CREATE TABLE public.welcome_messages_sent (user_id uuid PRIMARY KEY, sent_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.welcome_messages_sent TO service_role;
ALTER TABLE public.welcome_messages_sent ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.send_official_welcome_dm()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _official uuid; _rows int;
BEGIN
  SELECT user_id INTO _official FROM public.platform_accounts WHERE key = 'official';
  IF _official IS NULL OR _official = NEW.id THEN RETURN NEW; END IF;
  INSERT INTO public.welcome_messages_sent (user_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS _rows = ROW_COUNT;
  IF _rows = 0 THEN RETURN NEW; END IF;
  PERFORM set_config('app.bypass_dm_check', 'on', true);
  INSERT INTO public.direct_messages (sender_id, recipient_id, sender_username, content) VALUES (_official, NEW.id, 'pullbidlive',
E'Welcome to PullBid Live! 🎉\nWelcome to PullBid Live — we''re glad you''re here!\nYou''ve just joined a growing community built for collectors, sellers, and trading card enthusiasts. Whether you''re here to discover rare collectibles, shop for your next favorite card, sell items, participate in live auctions, or connect with other collectors, there''s a place for you here.\nHere''s what you can look forward to:\n🔴 Live Auctions: Watch live streams, interact with sellers, and bid on exciting collectibles.\n🛒 Marketplace: Buy, sell, and discover collectibles from the community.\n💎 Your Vault: Organize and showcase your personal collection.\n🤝 Community: Connect with collectors, share your passion, and discover new opportunities.\nWe''re constantly working to make PullBid Live a better experience for everyone.\nThanks for being part of our journey. Your support helps us grow, and we''re excited to have you with us!\nWelcome to the community. Welcome to PullBid Live!\nCollect. Connect. Compete. Repeat.');
  PERFORM set_config('app.bypass_dm_check', 'off', true);
  RETURN NEW;
EXCEPTION WHEN others THEN
  RAISE WARNING 'official welcome DM failed: %', SQLERRM;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.send_official_welcome_dm() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_profiles_official_welcome_dm AFTER INSERT ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.send_official_welcome_dm();