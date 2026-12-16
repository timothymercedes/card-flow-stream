# Founder enrollment (applications, Owner approval, Legendary Founder, individual limits)

APPLIED LIVE Dec 16 2026 as migration 0246 (Owner-approved, bytes identical to schema.sql). Run `bash release-candidates/founder-enrollment/run.sh`: throwaway Postgres from the structure-only snapshot, Founder Program 0239 + 0240, live-hash check of the five replaced functions (live-hashes.txt), schema.sql, scenarios, races, recovery. Last run: **123 checks passed**.

Covers: closed by default; applying grants nothing; only the Owner approves, rejects, waitlists, invites or manages; nobody acts on their own record; an Administrator who is a Legendary Founder refused on every Owner step and on direct table writes; Legendary only by the Owner; individual $1,000 limit honored where shares are calculated; suspension, removal and restoration; enrollment limit and unlimited; 60 simultaneous approvals against 20 places; referral code kept through renames; self-referral refused.

Switch off only with recovery.sql (closes applications, removes the apply/invite/decide entry points, keeps every record). rollback.sql is rehearsal-only and refuses once records exist.

The three Legendary Founders (#1 @MeekM, #2 @TheOnePieceShop, #3 @timmy013120, $1,000 monthly limit each) were enrolled once with scripts/founder-enrollment/enroll-legendary.ts on the Owner's written instruction; it is safe to rerun and not imported by the app.
