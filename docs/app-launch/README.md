# App launch campaign (iOS + Android)

- Page: `/app` (`src/routes/app.tsx`). While the status is `draft` it shows only in development and Lovable previews, with a review kit (creatives, email, checklist) below the page.
- Everything editable is in `src/lib/launchCampaign.ts`: status, store links, all copy, checklist. No database is involved.
- Statuses: `draft` (preview only) → `announced` (public page, buttons "Coming soon") → `live` (buttons link out).
- Download buttons link out only when status is `live` AND both stores have `approved: true` AND a public listing address (apps.apple.com / play.google.com). TestFlight and Play testing links are refused. Covered by `src/lib/launchCampaign.test.ts`.
- Regenerate the kit files after editing copy: `bun scripts/app-launch/export.ts`. Image exports come from `/app?creative=hero|square|story` in preview.
- Not linked from navigation or the sitemap yet; add those when announcing.
