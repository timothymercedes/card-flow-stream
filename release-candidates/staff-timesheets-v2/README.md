# Staff timesheets, step 2 (not applied)

Waits for the Owner's approval. Adds an independent reviewer for the Owner's own correction requests and a
server-recorded count of staff actions per shift. `schema.sql` is the complete change, `rollback.sql` returns the
database exactly to step 1 (0137), `run.sh` rehearses both on a throwaway database built from the structure-only
snapshot (the shared database is never contacted). The app already handles both states: until this is applied,
the Owner's own corrections wait with nobody able to decide them and the reviewer controls say so.
