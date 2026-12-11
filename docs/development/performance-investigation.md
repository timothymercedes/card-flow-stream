# Performance investigation (Dec 11 2026)

## What the two reported figures really measured
- "Page-to-page navigation 4.04 s" was the **first page load** after opening or reloading the site (the `client_nav` record), not moving between pages inside the app. Moving between pages was never timed.
- "Live-update connection 5.02 s" was the time for each live channel to connect (the `ws` record), not message delivery.

Both are now recorded apart: first page load, moving between pages (`route_change`, target under 1 s), live channel connection, and message delivery (`msg_delivery`, target under 0.5 s). Figures for the two new records start from this release.

## Causes found
1. Every page change closed and reopened the shell's live channels (cart, account hold, active show, messages, staff alerts): 34 joins per page change.
2. The same shell reads (cart count, holds, alerts, group chats, preferences, avatar bytes) were repeated on every page change: about 66 requests per change.
3. PB Bazaar database reads scanned whole tables: published product list 4.2 s per read, product search 5.9 s, and the background supplier check ran over a million scans (about 6.2 hours of database time in the recorded period).

## Changes and measurements
| Measure (same signed-in session, 10 page changes) | Before | After |
| --- | --- | --- |
| Live channel joins per page change | 34 | 11 |
| Requests per page change | about 66 | about 33 |
| Median page-to-page move (local) | about 340 ms | about 340 ms |
| Published Bazaar product list read (9,076 products) | 4,220 ms average | 4 ms |
| Supplier link lookups (153,888 links) | 14–59 ms each, table scans | index lookups, under 5 ms |

- Channels are kept for 4 seconds after a page closes and adopted by the next page that asks for the same subscription (src/lib/realtime.ts).
- Shell reads are remembered for 15–60 seconds per tab and refreshed immediately when a live update arrives (src/lib/recentRead.ts).
- Five lookups applied as migration 0195 (release-candidates/performance-indexes); undo with its rollback.sql. No record or rule changed.

## Not yet proven
- Production first-load and message-delivery figures need real traffic after publishing; the database's own slow-read totals are cumulative and will only show the gain over the coming days.
- The Bazaar title search (`ilike`) still scans; it needs a text-search lookup, prepared separately if the figures stay high.
- Slow first loads recorded on `/vault/discover`, `/market`, `/my-listings` and one group chat have not been individually traced.
