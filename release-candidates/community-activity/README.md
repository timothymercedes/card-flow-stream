# Automatic Community activity — live reference

P2-06. Applied Dec 9 2026 as migration 0156 with owner approval; migration 0157 makes every automatic timestamp writer skip deleted posts. This folder retains the reviewed final reference, rehearsal and record-preserving recovery.

## Member experience

Eligible public Vault announcements/items, scheduled shows, newly approved sellers, non-secret non-Arena achievements, Vault items opened to trade, and public Marketplace/PB Hub merchandise become ordinary Community posts. Cards carry a public-safe preview and a direct destination. A public Vault + trade action creates one item post rather than two.

Settings → Community activity sharing stores a master switch and six family switches in the existing account-synchronized `activity` payload. The feed works before this candidate: it falls back only for the four missing activity columns, never for network/permission failures. Owners can delete an automatic post through the existing soft-delete action without changing the underlying activity.

## Privacy and integrity

- A unique owner/kind/source index prevents duplicates through privacy flips, retries and concurrent generation; soft-deleted rows are not recreated.
- `social_post_visible` and `social_post_interactable` re-derive current source eligibility and the owner's choices on every read/interaction. Existing caller-scoped share/repost reads use the same post policy.
- Secret and Arena achievements, demos, sold/private Vault items, closed/expired/draft listings and past/deleted shows never qualify.
- Only the item name, public picture, public destination and achievement/show/listing title are copied. No Vault asking price, valuation, purchase price, cost, profit or pricing object is selected.
- Browser writes cannot set or alter activity identity/link/timestamp fields or replace an automatic preview. Source/preference changes touch the post so the feed's existing realtime hint clears cached cards.
- No new table, grant, notification, financial rule or production record is introduced.

## Verification

`run.sh` unsets managed database variables, builds a throwaway local Postgres from the structure-only snapshot plus the live account-sync candidate, checks the two replaced functions against hashes read from the live database, runs exact role-based assertions and a concurrent-generation check, then proves safe recovery and record-preserving behavior.

`recovery.sql` switches off generation and hides automatic posts from other members without deleting anything; owners can still manage their own posts and ordinary posts remain unaffected. `recovery-undo.sql` restores the reviewed source checks and triggers. `rollback.sql` is rehearsal-only and refuses while activity posts or preferences exist.

The live two-account activity → feed → reaction/comment/repost/share → opt-out/privacy revocation → deletion/restoration check passed and its test records were removed. Use `recovery.sql` to switch off generation and hide automatic posts without deleting anything; `recovery-undo.sql` restores the reviewed source checks and triggers. Never use the destructive rehearsal rollback once records exist.
