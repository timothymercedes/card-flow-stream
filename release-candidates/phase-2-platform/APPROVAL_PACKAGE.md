# Phase 2 platform — production approval package

Each entry is a database change prepared for Phase 2 that waits for the owner's separate approval.
Nothing listed here has been applied to the live database.

| # | Change | Requirement | Candidate | Isolated result | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Account-synchronized layout preferences (`member_layout_preferences`) | Phase 2 #4 Appearance & Layout | `release-candidates/account-layout-preferences` | Dec 8 2026: 25/25 checks, rollback and re-apply proven on a throwaway database | Awaiting owner approval; two-device browser check still to run in the isolated draft |

Applying any entry also needs the matching app setting and a publication, each listed in the candidate's README.
