# Broadcast viewer statistics (unique viewers, highest at one moment, guests)

Status: rehearsed (`run.sh`, 48 checks, Dec 19 2026) and APPLIED LIVE Dec 19 2026 under the Owner's completion
authorization of Dec 19 2026 03:56 UTC ("Complete persistent unique viewer counts, peak concurrent viewers, guest
attendance and broadcast analytics").

Why it exists: viewer presence rows are deleted as each viewer leaves and stage membership is deleted when a guest
leaves, so nothing about attendance existed once a broadcast ended. Summaries showed "Not recorded".

What `schema.sql` adds
- `live_stream_attendance`: one line per member per broadcast (viewer or guest), with first and last seen times.
- `live_stream_stats`: the highest number of viewers watching one broadcast at the same moment.
- `broadcast_stats_settings`: the moment recording began. Broadcasts that started earlier answer "not recorded".
- Two recording triggers (viewer presence, stage membership). Each swallows its own failure, so a viewer can
  always join. Ordinary 20-second heartbeats record nothing. The host is never counted.
- `broadcast_viewer_stats(stream)`: totals for the host of that broadcast, the Owner or an Admin. Nobody else.

Limits, stated plainly
- Only signed-in members are counted: signed-out visitors never write a presence row.
- "Watching at the same moment" means a presence heartbeat in the last 60 seconds, the same rule the live count uses.

What it does not do: it changes no existing table, function, show, order or balance, and no browser can read who
attended or write any of it.

Undo: production `recovery.sql` (keeps every record; reversed by `recovery-undo.sql`). `rollback.sql` is
rehearsal-only and refuses while records exist.
