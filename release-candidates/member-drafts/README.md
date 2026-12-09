# Private account draft metadata — not applied

P2-16 preparatory candidate for posts, Reels, listings and Vault entries. Existing published records, inventories, financial paths and permissions remain untouched.

- Owner-derived reads/writes, revision checks, fixed account locks and request identities prevent stale-device overwrite and duplicate saves.
- Removal hides the draft and keeps a tombstone; a late save cannot revive it. Production recovery only closes access and preserves records.
- Server adapters return unavailable until this separately approved candidate exists. No application import executes this SQL.
- This is **not full account draft recovery**: composer integration, per-request private media storage/download, file recovery, activity lists and browser/native acceptance remain outstanding. Existing device Reel drafts are preserved.
- Do not repurpose the existing preferences table or upload unpublished files into public photo/video folders.

Run `run.sh` only against its throwaway local database. Applying this candidate to the shared database requires separate owner approval; none has been given.