# Staff privilege separation — database change for your approval

**What it does**
- On the regular website and app, Owner and Admin accounts get the same answers as any member for full member account records and for posts and Stories of deactivated accounts — even while the personal staff code is unlocked.
- Inside the Staff Portal, with the personal staff code, nothing is taken away.
- Opening a private profile (or any other restricted section) now needs the personal staff code in the database step itself, for Owner, Admin, Moderator and Support. A refusal is recorded like every other attempt.

**How the database tells the portal apart**
Staff Portal screens mark their requests. The mark gives nothing by itself: the staff role, the personal staff code and an account in good standing are still required beside it. A member who sends the mark gets nothing (tested).

**Tested (31 checks, private copy of the live rules)**
All four roles on the regular site and in the portal, with and without the code; a member sending the mark; reason rule and role limits unchanged; every attempt recorded; undo restores the previous rules exactly and removes no record.

**What you should know before approving**
- The published site's staff screens do not send the mark yet. If this is applied before the next publication, staff screens on the published site lose member names until you publish. I recommend applying it together with the publication.
- It removes no record and creates none. Undo: `release-candidates/staff-privilege-separation/rollback.sql`.
- Not covered: other staff-only records (all orders, disputes, reports, the role list) stay readable from any page while the code is unlocked. That is a larger follow-up.
- The staff alert count for pending verifications in the top bar reads from regular pages, so after this change it shows only inside the Staff Portal screens.
- Moderator and Support accounts must each have their personal staff code set up before this is applied, or they cannot open private profiles.
