-- Rehearsal only: three minutes pass. The edited private message keeps its last-edited time; only the original
-- sent time decides. In the group, the messages marked "(old)" become 181 seconds old.
SET session_replication_role = replica;
UPDATE public.direct_messages SET created_at = now() - interval '181 seconds' WHERE id = 'd0000000-0000-4000-8000-000000000003';
UPDATE public.chat_group_messages SET created_at = now() - interval '181 seconds' WHERE content LIKE '%(old)%';
SET session_replication_role = DEFAULT;
