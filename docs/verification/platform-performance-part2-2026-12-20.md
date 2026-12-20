# Platform speed, part 2 — Dec 20 2026 (preview only, not published)

Commit: see `git log` entry "Speed, part 2". Full suite 16:34 UTC: 4,142 passed, 9 skipped, 0 failed. Build OK 16:33 UTC.
Independent review: 1 medium finding (Live list remembered across accounts) — fixed.

## Measured in the preview workspace (not the published site)
| Item | Before | After | How measured |
|---|---|---|---|
| Profile picture, one request | 262 KB, 2.2 s | 4.9 KB (small circle) / 24 KB (card), 0.55-0.6 s | 3 repeated requests each through the app |
| Vault card picture | 1.3 MB | 8.8 KB at card size | one request each through the app |
| Community Feed, pictures downloaded on open (signed in, desktop) | 609 KB in 4 requests | 4 KB in 1 request | browser run, same account |
| Back to Live from another page | "Checking live shows…" then list | list at once (67-164 ms, no loading state) | browser run |
| Server code loaded before the first page can be drawn | 5.21 MB in 161 files | 4.48 MB in 149 files | production build, import graph |
| Bazaar search, rehearsal copy, 12,003 products | 90 ms rare word, 91 ms common word | 0.05 ms, 7 ms | release-candidates/bazaar-search-index/run.sh (candidate, not applied) |

## What changed
1. Smaller picture copies: small places receive a copy sized for the box (96, 240 or 480 wide), made by the storage
   service from the untouched original; large views and editors keep the original. Same viewing checks, on every request.
2. Picture permission checks ask their independent questions together and no longer repeat the same check twice in
   a row; every question must still pass and the re-check after the file is fetched is unchanged.
3. Pictures in places that are not drawn (closed menus, the other screen layout) are not downloaded until drawn.
4. Returning to Live, Orders, the Notification Center and the conversation list shows what the member last saw in
   that tab while it is read again; cleared on sign-out and on any change of account; Live only within two minutes.
5. Live no longer flips to "Checking live shows…" each time any show changes.
6. The code of Home, Live, Market, Community and Chat is fetched when the browser is idle; never on data-saving or
   very slow connections; no content is requested early.
7. Five scheduled jobs and the EasyPost notice load payment, email, postage and push code only when they run.
8. Bazaar search uses the new database step when present and today's search otherwise.

## Not measured / not verified
- No timings on the published site: nothing was published. The figures above are from the preview workspace.
- Sized pictures on a real phone screen (sharpness was checked by size in a desktop browser run only).
- Whether resizing has a separate charge: Lovable's documentation names none (only storage and network usage);
  not confirmed beyond that. Switch: SIZED_PICTURES in src/lib/storageMedia.ts.
- Bazaar search on the live database (needs approval to apply).
- Email formatting code (about 190 KB) is still loaded at server start-up through the tracking notices.

## Still open
- Largest remaining start-up item: one 1.19 MB file holding the page list and English text.
- Feed author pictures use a second picture route (/api/personal-media) that was not changed.
