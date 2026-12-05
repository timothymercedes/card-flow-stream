# Message evidence: retention, privacy and purge review (review only — nothing changed)

State read from the shared database on Dec 5 2026: 17 evidence records (all from test members), 0 on hold, earliest end date Dec 5 2028.
No scheduled job calls the purge. Nothing was purged, and no period was changed.

## What is in force today
| Rule | How it is enforced |
| --- | --- |
| Every edit, unsend, removal, pin, unpin and report keeps the earlier text/attachment, who did it and when | Written inside the database actions themselves |
| Records cannot be changed | Database guard: only the end date and the hold flag may ever change |
| Records cannot be deleted early | Database guard refuses deletion while on hold or before the end date, for every caller |
| Members, hosts, moderators and visitors cannot read records | No access granted; checked again today with host, viewer and visitor |
| Staff review | Owner and admins only, written reason of 10+ characters, the view is logged before anything is shown |
| Account deletion | Evidence is kept until its end date (deliberately not erased with the account) |
| Default period | 24 months from the event (proposal, awaiting owner approval) |

## Purge mechanism that exists but is switched off
purge_expired_message_evidence(): service-only, deletes records past their end date that are not on hold. Not scheduled.

## Gaps to close before any automatic purge is approved
1. Holds are manual only. A report keeps a copy but does not put it on hold, and no screen sets or lifts a hold. The proposed
   "kept until 12 months after the case closes" rule is therefore not enforced yet.
2. The purge removes records but not the stored files of unsent/removed attachments; those files would stay forever.
   A purge must delete the file first, then the record.
3. The staff view log (36 months proposed) has no purge of its own.
4. Privacy wording: the Privacy Policy should state that edited, unsent and removed messages are kept for safety and dispute review,
   for how long, and who may see them. Erasure requests: records may be kept while needed for legal claims; a documented exception is needed.
5. The staff evidence screen shows records by member; there is no export or per-case bundle yet.
6. Live chat moderation actions (mute, timeout, ban) are kept without an end date; decide whether they follow the same period.

## Decisions needed from the owner (no default will be applied)
- Approve or change: 24 months general, hold until 12 months after a case closes, 36 months for the staff view log.
- Whether reports and disputes should place a hold automatically.
- Whether to allow an automatic nightly purge at all, once gaps 1–3 are closed and tested on a throwaway database.
