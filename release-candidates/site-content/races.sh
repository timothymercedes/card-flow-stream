#!/usr/bin/env bash
# Twenty publishes at the same moment: every one must get its own version number, with no gap and no failure.
P="$1"
OWNER=$($P -At -c "select uid('owner')")
BEFORE=$($P -At -c "select coalesce(max(version),0) from site_content_versions")
for i in $(seq 1 20); do $P -c "set role service_role; select public.site_content_publish('$OWNER', jsonb_build_object('n', $i))" >/dev/null 2>&1 & done; wait
$P -c "select ck('twenty simultaneous publishes each get their own number', (select count(*) || '/' || max(version) from site_content_versions where version > $BEFORE), '20/' || ($BEFORE + 20))" >/dev/null
$P -c "select ck('the published content is the highest version', (select published_version from site_content_state), (select max(version) from site_content_versions))" >/dev/null
$P -c "select ck('visitors read exactly what that version holds', (select public.site_content_public()->'content'), (select content from site_content_versions order by version desc limit 1))" >/dev/null
