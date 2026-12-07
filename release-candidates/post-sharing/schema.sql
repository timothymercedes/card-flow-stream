-- REVIEW CANDIDATE ONLY. Not a migration; never applied automatically.
-- Adds two NEW tables for post sharing. It changes no existing table, policy, function or grant.
-- Members never read or write these tables directly: the app's server checks that the member may see
-- the original post (audience, blocks, moderation) and then writes with the service credential.

-- 1) A repost is a pointer to the original post. No caption, picture or video is copied.
CREATE TABLE public.post_reposts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  source text NOT NULL CHECK (source IN ('feed', 'personal')),
  post_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT post_reposts_one_per_member UNIQUE (user_id, source, post_id)
);
CREATE INDEX post_reposts_by_post ON public.post_reposts (source, post_id);
CREATE INDEX post_reposts_by_member ON public.post_reposts (user_id, created_at DESC);
GRANT ALL ON public.post_reposts TO service_role;
ALTER TABLE public.post_reposts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_reposts FORCE ROW LEVEL SECURITY;

-- 2) One row per member, post, channel and (for messages) recipient, so repeated taps count once.
CREATE TABLE public.post_share_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  source text NOT NULL CHECK (source IN ('feed', 'personal')),
  post_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('message', 'link', 'external')),
  dedupe_key text NOT NULL DEFAULT '' CHECK (length(dedupe_key) <= 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT post_share_events_once UNIQUE (user_id, source, post_id, channel, dedupe_key)
);
CREATE INDEX post_share_events_by_post ON public.post_share_events (source, post_id, channel);
GRANT ALL ON public.post_share_events TO service_role;
ALTER TABLE public.post_share_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_share_events FORCE ROW LEVEL SECURITY;
