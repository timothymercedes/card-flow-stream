# Staff timesheets, step 3 (not applied)

Fix for correction decisions failing on the live site: the notice used a notification type the notifications
trigger refuses, which undid the decision. `run.sh` rehearses steps 1-3 with notifications switched on as live
(`WITHOUT_FIX=1 bash run.sh` reproduces the failure). Waits for the Owner's approval.
