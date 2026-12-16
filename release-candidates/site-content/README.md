# Customize PullBid Live — website content records

Applied live Dec 16 2026 as migration 0249 (Owner-approved; identical to `schema.sql`).

- `site_content_state`: the current draft and the published content. `site_content_versions`: a permanent numbered copy of every publish. `site_content_events`: permanent change history.
- Browsers may call only `site_content_public()` (published content). Every other step is service-only and repeats the Owner check; the app server also requires the unlocked personal staff code.
- Rehearsal: `bash run.sh` (throwaway local Postgres, 62 checks incl. 20 simultaneous publishes). Switch off editing: `recovery.sql` (keeps all records; the site keeps the last published content).
- Legal agreements are not stored here.
