-- Rehearsal only: an accepted conversation between two invented members, with messages of known ages.
-- Run just before the app checks, because the ages matter.
SET session_replication_role = replica;
INSERT INTO public.message_requests (sender_id, sender_username, recipient_id, status)
VALUES ('aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', 'bbbbbbbb-0000-4000-8000-0000000000bb', 'accepted');
INSERT INTO public.direct_messages (id, sender_id, sender_username, recipient_id, content, kind, created_at) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', 'bbbbbbbb-0000-4000-8000-0000000000bb', 'fresh one', 'text', now()),
  ('d0000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', 'bbbbbbbb-0000-4000-8000-0000000000bb', 'old one', 'text', now() - interval '181 seconds'),
  ('d0000000-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', 'bbbbbbbb-0000-4000-8000-0000000000bb', 'a minute old', 'text', now() - interval '60 seconds'),
  ('d0000000-0000-4000-8000-000000000004', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', 'bbbbbbbb-0000-4000-8000-0000000000bb', 'fresh to unsend', 'text', now()),
  ('d0000000-0000-4000-8000-000000000005', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', 'bbbbbbbb-0000-4000-8000-0000000000bb', 'old to unsend', 'text', now() - interval '181 seconds'),
  ('d0000000-0000-4000-8000-000000000006', 'bbbbbbbb-0000-4000-8000-0000000000bb', 'bob', 'aaaaaaaa-0000-4000-8000-0000000000aa', 'from bob', 'text', now());
SET session_replication_role = DEFAULT;
