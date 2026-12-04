# Daily Buyer Digest — daylight-saving-safe schedule (PREPARED Dec 4 2026, NOT released)

Goal: the digest runs at 9:00 AM America/New_York all year.

## Today (live)
- Job `daily-buyer-digest-managed` (id 38): `0 14 * * *` → 9:00 AM New York only in winter (EST).
  From Mar 14 2027 it would run at 10:00 AM New York unless replaced.
- The published code ignores any `{timeZone, localHour}` in the request, so it runs on every call.

## Held code (not published)
`src/routes/api/public/hooks/daily-buyer-digest.ts` reads an optional `{ "timeZone", "localHour" }` from the
scheduler's request (`src/lib/scheduleLocalHour.ts`): it runs only when the current hour in that time zone
equals `localHour`, and answers `{ ok: true, skipped: "outside_local_hour" }` otherwise. A request without
those values always runs, so the current job 38 keeps working unchanged after the release.
Tests: `src/test/scheduleLocalHour.test.ts` (winter, summer, both changeover days, invalid input).

## Replacement — exact steps, in this order, each needing the owner's go-ahead
1. Publish the held digest change (it is part of the held work; an isolated release like the two earlier
   ones is possible: the handler, `src/lib/scheduleLocalHour.ts` and its test only).
2. Confirm on the live site: an authorised call with `{"timeZone":"America/New_York","localHour":<an hour that
   is not now>}` answers `skipped`, and an unauthorised call answers 401.
3. Create two managed schedules, same endpoint `/api/public/hooks/daily-buyer-digest`, same body
   `{"timeZone":"America/New_York","localHour":9}`:
   - `daily-buyer-digest-ny-9am-a` — `0 13 * * *` (9 AM during daylight time)
   - `daily-buyer-digest-ny-9am-b` — `0 14 * * *` (9 AM during standard time)
   Exactly one of the two passes the gate on any day; the other answers `skipped`.
4. Watch one day: one `200` with a send summary and one `skipped`.
5. Only then delete job 38 (`daily-buyer-digest-managed`).

Never do step 3 before step 1: the published code would run on BOTH calls and email every buyer twice.
(The digest is also de-duplicated per buyer per day, which limits the damage, but the order above avoids
relying on it.)

## Rollback
Delete the two new schedules and re-create `daily-buyer-digest-managed` at `0 14 * * *` with body `{}`.

## Deadline
Before Mar 14 2027 (start of daylight time). Until then job 38 is correct.
