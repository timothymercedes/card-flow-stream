# Launch fixes — Dec 16 2026

Owner-approved in chat on Dec 16 2026. Three additive parts in `schema.sql`:

1. `personal_social_identities.social_links` — a member's own saved social links (at most eight, checked list).
2. `member_synced_state` accepts the kind `mgmt_shortcuts`, so Management Center Quick Access follows the staff account.
3. `live_broadcast_health` + `report_broadcast_health` + `live_bidding_paused` + a guard on `live_bids`: new bids are
   refused while the host's own device reports the broadcast down, or was sending it and has been silent for 60 seconds.
   Shows nobody reports for, and shows sent from an outside encoder, are never paused. Only the host can report, so a
   viewer's connection problem cannot pause a show. Existing bids, rounds, orders and payment holds are not touched.

Rehearse: `nix shell nixpkgs#postgresql_17 -c bash run.sh` (the sandbox's own initdb lacks a library).
Switch off in production with `recovery.sql` (keeps every record; reversed by `recovery-undo.sql`).
