# Team Testing consolidation — reconciliation report (Dec 15 2026)

Draft: Critical Launch Readiness. Source: Project Welcome Workshop (Team Testing), snapshot b1179457. Nothing was applied to the production database and nothing was published.

## Result

- All 79 Team Testing database changes (its 0012–0090) were reviewed one by one.
- 69 were rehearsed on a throwaway copy of this draft's real structure and recorded as ONE change (0232), final versions only; 0233 sets the PB Hub switch closed.
- Proof (port.sh): the recorded change reproduces the selected Team Testing state exactly (11,284 objects compared); after applying, this draft's structure matches it.
- Switch-off (recovery.sql): 3,209 earlier steps and rules return, all 399 tables and 4,257 columns and every record stay. One function stays tighter on purpose.
- Net effect: 22 new tables, 8 new columns, 61 new and 87 replaced functions, 63 new / 27 changed / 7 removed access rules. No table or column removed.
- App: 538 Team Testing files brought in, 4 combined by hand with the newer main-version work (Home Quick Access kept), 7 wallpapers transferred, 50 files held (test tools and their tests).
- Checks on Dec 15 2026 in this draft: compile clean; 3,299 tests passed, 0 failed, 9 skipped; nine signed-in screens opened without errors.

## Classification totals

- Brought in, switched off or held — needs separate Owner approval: 9
- Duplicate or superseded (only the final version recorded): 12
- Required for production (brought in): 49
- Testing-only (left out): 8
- Already in the original project: 1

## Every change

| No. | Change | Class | Note |
|---|---|---|---|
| 0012 | private media exact bindings | Brought in, switched off or held — needs separate Owner approval | private picture checks; existing pictures are registered so they keep showing — please look at Vault and order pictures on the preview |
| 0013 | private media provenance | Duplicate or superseded (only the final version recorded) | later revisions of the picture-binding step in 0012 |
| 0014 | private media binding trigger fix | Duplicate or superseded (only the final version recorded) | later revisions of the picture-binding step in 0012 |
| 0015 | enforce staff codes reports disputes | Required for production (brought in) |  |
| 0016 | temporary exact fixture cleanup | Testing-only (left out) | opens permanent audit / staff-history protection to delete named test rows |
| 0017 | restore original dispute integrity | Already in the original project | only restores the original dispute protection that 0016 opened; the original is unchanged here |
| 0018 | remove exact temporary staff history | Testing-only (left out) | opens permanent audit / staff-history protection to delete named test rows |
| 0019 | gate case staff related reads | Required for production (brought in) |  |
| 0020 | isolated test seller withdrawal verification | Testing-only (left out) | lets a Stripe TEST account pass the payout identity check |
| 0021 | add personal profile wallpapers | Required for production (brought in) |  |
| 0022 | close confirmed security findings | Required for production (brought in) |  |
| 0023 | restrict configuration reads | Required for production (brought in) |  |
| 0024 | add label purchase duplicate guard | Required for production (brought in) |  |
| 0025 | add private flex playback grants | Required for production (brought in) |  |
| 0026 | index private flex grant users | Required for production (brought in) |  |
| 0027 | gate user reports staff code | Required for production (brought in) |  |
| 0028 | migration | Required for production (brought in) |  |
| 0029 | gate suspensions and deactivated roles | Required for production (brought in) |  |
| 0030 | gif offers | Required for production (brought in) |  |
| 0031 | suspended staff lose moderation and badge access | Required for production (brought in) |  |
| 0032 | staff checks respect suspension and code | Required for production (brought in) |  |
| 0033 | close staff order trust and deactivation gaps | Required for production (brought in) |  |
| 0034 | isolated single order live shipping | Testing-only (left out) | shipping tool bound to one test order and two test accounts |
| 0035 | atomic single order shipping controls | Testing-only (left out) | shipping tool bound to one test order and two test accounts |
| 0036 | beta code gate and bounded public actions | Required for production (brought in) |  |
| 0037 | owner in app quote approval | Testing-only (left out) | shipping tool bound to one test order and two test accounts |
| 0038 | preserve unchanged shipment and record failed label | Testing-only (left out) | shipping tool bound to one test order and two test accounts |
| 0039 | record uncharged label attempts | Testing-only (left out) | shipping tool bound to one test order and two test accounts |
| 0040 | pb smart scan private preparation evidence | Required for production (brought in) | PB Smart Scan; named test-account exception and test-order correction removed |
| 0041 | staff roster requires personal code | Required for production (brought in) |  |
| 0042 | smart scan combined order locking | Duplicate or superseded (only the final version recorded) | earlier revision of the Smart Scan completion step (0043 is final); named test-account exception removed |
| 0043 | smart scan label closeup auto redaction | Required for production (brought in) | PB Smart Scan; named test-account exception and test-order correction removed |
| 0044 | smart scan single buyer notice | Required for production (brought in) |  |
| 0045 | smart scan device diagnostics | Required for production (brought in) |  |
| 0046 | carrier event processing state | Required for production (brought in) |  |
| 0047 | migration | Required for production (brought in) |  |
| 0048 | combo streak requires real bid | Required for production (brought in) |  |
| 0049 | enforce pickup only listings | Required for production (brought in) |  |
| 0050 | pickup safe exit protection | Required for production (brought in) |  |
| 0051 | pickup lapsed appointment reschedule | Duplicate or superseded (only the final version recorded) | earlier revision of pickup appointment steps (0053 is final) |
| 0052 | pickup notice order links | Duplicate or superseded (only the final version recorded) | empty placeholder |
| 0053 | pickup notice order links apply | Required for production (brought in) |  |
| 0054 | pickup safety selfies | Required for production (brought in) |  |
| 0055 | pickup confirmed coordination and location proof | Required for production (brought in) |  |
| 0056 | pickup readiness and selfie appointment binding | Required for production (brought in) |  |
| 0057 | pickup coordination atomic participant checks | Required for production (brought in) |  |
| 0058 | message request accept and pickup mutual find | Required for production (brought in) |  |
| 0059 | security warnings dec15 | Required for production (brought in) |  |
| 0060 | card set checklist projection | Required for production (brought in) |  |
| 0061 | stream input issuance | Required for production (brought in) |  |
| 0062 | listing publish requires seller verification | Brought in, switched off or held — needs separate Owner approval | seller payout-identity gate for publishing and sale shows: steps installed, gates NOT switched on; no test payment mode row |
| 0063 | sale show requires seller verification | Brought in, switched off or held — needs separate Owner approval | seller payout-identity gate for publishing and sale shows: steps installed, gates NOT switched on; no test payment mode row |
| 0064 | migration | Required for production (brought in) |  |
| 0065 | migration | Required for production (brought in) |  |
| 0066 | moderation publication and independent staff review | Required for production (brought in) |  |
| 0067 | account bound beta and isolated pickup payments | Brought in, switched off or held — needs separate Owner approval | private beta admission: installed switched OFF, so the site stays public (0074 also closes trade/checkout review findings, which are active) |
| 0068 | beta credential revocation and grant index | Duplicate or superseded (only the final version recorded) | earlier revision of the beta admission check (0071 is final) |
| 0069 | personal code required for audit history | Required for production (brought in) |  |
| 0070 | sensitive administrative personal code boundary | Required for production (brought in) |  |
| 0071 | explicit owner approved beta testers | Brought in, switched off or held — needs separate Owner approval | private beta admission: installed switched OFF, so the site stays public (0074 also closes trade/checkout review findings, which are active) |
| 0072 | pb hub phase2 launch gate | Brought in, switched off or held — needs separate Owner approval | PB Hub launch switch: starts CLOSED by Owner decision Dec 15 2026 |
| 0073 | pb hub trusted phase2 readiness | Duplicate or superseded (only the final version recorded) | final version of the PB Hub switch step folded into 0072 |
| 0074 | deep scan trade review account and checkout closure | Brought in, switched off or held — needs separate Owner approval | private beta admission: installed switched OFF, so the site stays public (0074 also closes trade/checkout review findings, which are active) |
| 0075 | beta invite atomic input validation | Duplicate or superseded (only the final version recorded) | intermediate and diagnostic versions of the invitation step (0080 is final) |
| 0076 | beta invite service redemption row security | Duplicate or superseded (only the final version recorded) | intermediate and diagnostic versions of the invitation step (0080 is final) |
| 0077 | beta invite redemption diagnostic | Duplicate or superseded (only the final version recorded) | intermediate and diagnostic versions of the invitation step (0080 is final) |
| 0078 | beta invite redemption visibility diagnostic | Duplicate or superseded (only the final version recorded) | intermediate and diagnostic versions of the invitation step (0080 is final) |
| 0079 | beta invite redemption code diagnostic | Duplicate or superseded (only the final version recorded) | intermediate and diagnostic versions of the invitation step (0080 is final) |
| 0080 | beta invite atomic case insensitive redemption | Brought in, switched off or held — needs separate Owner approval | private beta admission: installed switched OFF, so the site stays public (0074 also closes trade/checkout review findings, which are active) |
| 0081 | banned staff lose moderation history | Required for production (brought in) |  |
| 0082 | protect paid stream promotion fields | Required for production (brought in) |  |
| 0083 | notification dismissal | Required for production (brought in) |  |
| 0084 | avatar propagation and seller cards | Required for production (brought in) |  |
| 0085 | message requests live updates | Required for production (brought in) |  |
| 0086 | personal appearance | Required for production (brought in) |  |
| 0087 | appearance synced kind | Required for production (brought in) |  |
| 0088 | message request identity guard | Required for production (brought in) |  |
| 0089 | tester isolation | Brought in, switched off or held — needs separate Owner approval | tester privacy: installed with an empty tester list, so nothing is hidden |
| 0090 | suspension writes require staff code | Required for production (brought in) |  |

## Needs your decision before production

1. Seller payout-identity gates (0062/0063): prepared, not switched on. Switching on stops sellers without completed payout identity from publishing sale items or starting sale shows.
2. Private beta admission and tester privacy: installed off / empty.
3. Private picture checks: the Vault and order picture areas are still public file areas; making them private is a separate step.
4. Local Pickup card payments run only in a test environment; real pickup payments are not enabled by this draft.
5. Two Owner test screens (seller preview, controlled test shipment) and the test-account reset tool were not brought in; three helper files they shared remain and refuse every backend except Team Testing.

## Not verified

- No check against production data: the picture registration and the profile-picture update ran only on this draft's example data.
- Phone-size screens, seller and staff screens, payments and Local Pickup flows were not re-run after the import.
- Four tests were adjusted for this environment and four Team Testing tests that read its own migration files were held.
