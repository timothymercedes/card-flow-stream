# Team Testing consolidation - findings before anything is imported (Dec 15 2026)

Status: **investigated and rehearsed; nothing imported, no database change recorded.** Source: Project Welcome Workshop
(Team Testing) read-only snapshot `b1179457`. This draft: Critical Launch Readiness at `8daca4f2`.

## Facts established
1. Team Testing was built from THIS draft (its VERSION.txt names `8daca4f2`). It therefore already contains the Critical
   Launch Readiness work and database changes 0200-0231. It cannot be brought into the main version without them.
2. The counts 248 new / 427 shared were measured against the main version (`7c00af01`). Measured against this draft, the
   real difference is 215 new and 365 changed files under `src` (lists in this folder), plus `@zxing/library`.
3. The seven database scripts "0200-0206" written in the Team Testing chat are short summaries. They are not the Team
   Testing database changes, and numbers 0200-0206 are already used in this draft by other changes.
4. The real Team Testing database work is 79 files (its 0012-0090). Rehearsed here on a throwaway database that starts
   from this draft's structure (`rehearse.sh`, result in `rehearsal-result.txt`): 78 apply in order; 0020 refuses to run
   outside Team Testing, by design. Net effect (`object-delta.txt`): 23 new tables, 8 new columns on existing tables,
   59 new and 88 replaced functions, 33 new triggers, 90 new or changed access rules (7 removed), 49 indexes.
   No table or column is removed.
5. Main had four newer commits this draft lacked (Home Quick Access, personalization choices). They were combined into
   this draft file by file; Quick Access is on the homepage here.

## Test-only material that must not travel toward production
- 0016 / 0018: open the permanent audit and staff-history protections to delete named test rows (0017 and the second
  half of 0018 close them again).
- 0020: lets a Stripe TEST account satisfy the payout identity check ("Team Testing only").
- 0034-0039 `team_live_shipments` and its functions: bound to one test order and two test accounts.
- 0040 / 0042 / 0043 Smart Scan: contain an exception for one named staff account on one named test order.
- 0077-0079: diagnostic versions of the invitation step (0080 is the final one).
- 0089 tester isolation, beta admission tables: Owner decision pending on public access (see Team Testing merge notes §8).
- App code naming test accounts or the Team Testing address: the team shipping tool, owner seller preview, tester
  functions, email link base, and 11 image pointers that only resolve inside Team Testing (wallpapers, logos) and must
  be transferred as files.

## What a correct import looks like
Take each file's latest Team Testing revision three-way against `8daca4f2`; record the database changes from the real
files (numbered after 0231, final function bodies only, test-only parts left out or neutralised); production undo is a
switch-off script that keeps every record. Then regenerate database types, build, run the full suite and the browser
checks. Nothing reaches the app until the Owner accepts the draft.
