# Google sign-in — traced behavior and resolution plan (Dec 6 2026, nothing changed)

## What actually happens (read-only trace, both pullbidlive.com and the preview)
1. The Google button calls the hosted sign-in helper, which opens `/~oauth/initiate?provider=google&redirect_uri=<site>`.
2. That forwards to the hosted broker (`oauth.lovable.app/initiate`) with the project id.
3. The broker forwards to Google with `redirect_uri=https://pullbidlive.com/~oauth/callback`, `scope=openid email profile`
   and **`client_id` = two IDs joined by a comma** (first: a non-iOS client, second: the iOS client).
4. Google immediately answers with its sign-in error page (invalid client). No account picker is ever shown.
The app never chooses the `client_id`; application code cannot correct it, and no workaround was added.

## Which field supplies it
Sign-in settings → Google → "Your own credentials" → **Client ID**. Lovable's documentation describes exactly two
fields there (Client ID, Client secret), one Google client at a time, and no "additional client IDs" field. The
sign-in service underneath tolerates a comma list when it checks tokens from the iPhone sheet (that is why adding
the iOS ID stopped "Unacceptable audience"), but the broker sends the field to Google unchanged, which breaks every
browser sign-in.
- Primary Web client ID: the only value Google accepts in the browser redirect. Must be a "Web application"
  client with `https://pullbidlive.com/~oauth/callback` among its authorized redirect URIs.
- iOS client ID: only an extra accepted audience for tokens from the iPhone's native Google sheet. It must never
  appear in the browser redirect.

## The trade-off
With one field, today it is either website Google sign-in (Web ID only) or the iPhone native sheet (comma list).
Not both, unless the broker is changed by Lovable to send only the first ID.

## Safest order (each step needs separate approval)
1. Publish a small app change so the iPhone app uses the already-built in-app browser Google flow (returns to the
   app through the existing pullbidlive.com app links) whenever the native sheet is switched off by a server
   setting. No new phone build. Unverified on a real device until then.
2. Change the Client ID field to the Web client ID only (secret unchanged). Then re-run the trace: expect one
   client ID and Google's account picker; test sign-in on the website with a test account.
3. Test Google on the iPhone through the in-app browser flow. If it fails, step 2 can be reverted in one edit
   (restore the comma list) to return to today's state.
4. Optional: ask Lovable to make the broker use only the first ID of the list; if delivered, the native sheet can
   be switched back on with both IDs listed.
Not recommended: "Managed by Lovable" mode (website works, iPhone sheet is rejected, consent screen is not
PullBid Live's).

## Not verified
- That the first ID is a "Web application" client and has the callback URI — only visible in Google Cloud Console.
- Whether the iPhone native sheet currently signs in successfully with the comma list.
- Apple sign-in end to end.
