# Staff timesheets, step 3 (applied Dec 7 2026 UTC as migration 0139, Owner-approved)

Fix for correction decisions failing on the live site: the notice used a notification type the notifications
trigger refuses, which undid the decision. `run.sh` rehearses steps 1-3 with notifications switched on as live
(`WITHOUT_FIX=1 bash run.sh` reproduces the failure). Applied after the Owner approved it; the live approval of the test correction then went through.
