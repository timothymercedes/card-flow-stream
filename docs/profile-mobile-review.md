# Profile/mobile review — separate Main source change

November 29, 2026. No production SQL, uploads, media transfers, providers, deployment or publishing.

## Implemented

- Kept the approved personal collector profile separate from Account settings, seller storefront, Marketplace and streaming.
- Owner actions use constrained phone grids, including the Account settings link; avatar/camera targets are reachable and profile text wraps without horizontal overflow.
- Profile and Customize dialogs fit the visible viewport, including a shortened keyboard-sized viewport. Inputs use phone-safe text sizing, errors stay in the dialog, and Save/Cancel controls remain reachable.
- Added owner **Edit About** using the existing identity bio save and checked readback. The existing visitor About projection remains privacy-scoped and behind the unchanged visitor-release gate.
- Photos contains actual owner post images with loaded parent posts, deduplicated and excluding avatar/cover/video/orphan bindings. Added owner-scoped earlier feed photo reads, without copying or deleting content.
- Added actual local photo/video selection previews with object URL cleanup. These are explicitly **not uploaded**. Existing server upload/removal locks remain intact because private-media validation, moderation and atomic replacement have not been reviewed; controls no longer imply a successful upload or offer a working removal when it is blocked.
- Added per-photo Public/Private/Follow post choices for private social media, owner-derived RPC writes and exact separate readback. Missing schema/RPC does not claim success. Existing feed photo controls are disabled rather than falsely claiming revocable privacy over public-origin files.
- Visitor projection and `/api/personal-media` authorization intersect profile, post and photo permission; Private photos disappear from both metadata and byte reads. Public never broadens a private/follower parent, and block checks still win. Missing/invalid per-photo authorization fails closed.

## Unapplied proposal

`release-candidates/profile-mobile/0073_personal_photo_privacy.sql` is separate from `security-eight/0072_security_eight.sql` and outside registered migration directories.

It proposes one additive `photo_visibility` column with `inherit` default, preserves existing parent audiences, exposes only caller-derived image/post-owner privacy writes, checks active account status, keeps direct media/storage SELECT owner-only, and leaves visitor bytes behind the existing authorization endpoint. It does not unlock uploads/visitors, update bucket settings, move files or delete content.

No production schema inspection was performed for this later profile task. The candidate is based on checked-in owner-media schema and must be reconciled/tested in a separately authorized environment before applying. SQL execution, actual RPC ownership/rollback/idempotence and storage policies were **not** exercised.

## Tests and browser evidence

- Profile focused suite: **67 passed in five files** — `personalPhotoPrivacy.test.ts` (15), `personalProfileAudience.test.ts` (26), `personalCustomization.test.ts` (10), `personalProfileCandidate.test.ts` (10), `personalProfileRelease.test.ts` (6).
- Combined focused verification, including the previous six security files: **150 passed in eleven files**. Eight-finding regression tests still pass unchanged.
- Automatic compilation/typecheck: latest **build OK**. No broad suite or manual build was run.
- Isolated browser source checks at **390×844, 360×800, 1280×1800 and 390×430** passed: no page overflow, reachable Edit profile/Save/Cancel, About save/readback, Photos/Private selection/readback, Customize dialog, local file picker/preview and deliberately disabled upload save. Screenshots were inspected.
- Browser harness ran the actual profile/design components with mocked session/server/database/storage responses and blocked all external requests. It did not sign into a real account or upload anything. Temporary harness/screenshots live under `/tmp/browser/profile-mobile`.

## Remaining blockers

1. **New photo persistence:** reviewed upload validation/moderation/atomic replacement is still required. Existing server/client locks were not bypassed for a UI fix.
2. **Per-photo database authorization:** separately approve and test the additive proposal. Until then photo privacy save is disabled or fails closed; it is not enforced by an unapplied migration in production.
3. **Legacy feed images:** independent privacy requires an approved object manifest/private-media transfer and caller cutover. Existing public URLs/copies cannot be revoked by a dropdown; no files were moved or deleted.
4. **Visitor release:** remains OFF unless separately approved; About visitor readability is implemented inside the existing projection, not a release of private profiles.
5. **Actual iPhone keyboard, real owner photo/account data and cross-account storage tests:** remain unverified; fixture/browser tests do not prove live persistence. No newly attached screenshots were identifiable for this request, so verification used source pressure points and explicit screen sizes.

## Changed files

- UI: `src/components/PersonalProfileCandidate.tsx`, `src/components/PersonalPhotoPreviews.tsx`, `src/hooks/usePersonalDialogViewport.ts`, `src/styles.css`.
- Owner/gallery/privacy: `src/lib/personalProfileCandidate.functions.ts`, `src/lib/personalPhotoPrivacy.ts`, `src/lib/personalPhotoPrivacy.functions.ts`.
- Visitor authorization: `src/lib/personalProfileAudience.ts`, `src/lib/personalProfileVisitor.server.ts`.
- Tests: `src/lib/personalPhotoPrivacy.test.ts`, `src/lib/personalProfileAudience.test.ts`.
- Proposal: `release-candidates/profile-mobile/0073_personal_photo_privacy.sql`.
- Documentation: this file, `roadmap.md`, `src/lib/AGENTS.md`.

Security-eight code/proposal/docs are not reverted or modified by this profile change. The security review remains at `docs/security-eight-review.md`, with production enforcement separately gated.