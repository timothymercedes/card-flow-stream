# Payment release single-row repair

Applied live Dec 25 2026 as 0286 with Owner approval. Replaces only the three Owner controls, adding `WHERE id = true` to the four updates. No row changes or privilege changes.

The live Data API authenticator loads `safeupdate`; the original isolated rehearsals did not reproduce that safety setting. The original whole-table updates were therefore refused in the Owner UI. Both production recovery scripts now also target the singleton row.

Run `python3 release-candidates/payment-release-row-fix/run.py` to stage disposable copies of the existing rehearsals and inject the repaired functions. PB Bazaar: 66 checks passed. Local Pickup: 120 checks passed. The runner also verifies explicit row filters on every repaired update and both recovery scripts. It never contacts the shared database.

The original applied candidate bodies remain verbatim. No switches open during application. Owner browser retry remains the final production UI acceptance check; no actual payment or ID check was performed.
