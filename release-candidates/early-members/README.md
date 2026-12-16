# Early Member Collection

Permanent recognition badges for the first 1,000 eligible members: Original 50 (#1-50), Pioneer 100 (#51-100), Elite 200 (#101-200),
First 500 (#201-500), First 1,000 (#501-1,000). Recognition only; no money, fee, commission or Founder rule is touched.

APPLIED LIVE Dec 16 2026 with Owner approval: migrations 0247 and 0248. Nine exclusions were recorded and the eight approved existing
members received Original 50 #1-#8 in exact registration order. The opening step targets the single settings row by `id = true`;
all 57 isolated checks and five app tests passed, and live badge lookups returned all eight labels.

- `schema.sql`: four RLS-locked tables (settings, exclusions, members, history), the numbering functions, the profile-insert step and the
  profile badge list with the Early Member badge added. Replaces one live function, `get_profile_badges` (hash in `live-hashes.txt`).
- Numbers are given only by `early_member_assign` under a lock, as the highest number ever used plus one, so none is reused. Members rows
  cannot be deleted, renumbered or moved to another account by anyone; history is append-only.
- Nothing is numbered until the Owner opens the collection (`early_member_open`), which numbers eligible existing accounts by registration
  date. Afterwards a confirmed new account is numbered as it registers, or when the member first signs in after confirming.
- Eligible: confirmed email, not deleted or banned, not on the exclusion list (internal test, demonstration, official, automated, fraud).
- `run.sh`: 57 checks on a throwaway database (order, classifications, one per account, permanence, refusals for visitors, members,
  Administrators and direct server writes, 40 simultaneous sign-ins, the stop at 1,000, safe switch-off).
- `recovery.sql`: production switch-off; keeps every record and every badge already given.
- `scripts/early-members/open.ts`: the one-off that records the Owner-confirmed exclusions and opens the collection.
