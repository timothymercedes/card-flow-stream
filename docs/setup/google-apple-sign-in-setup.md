# Branded Google and Apple sign-in — exact setup steps

Prepared December 15, 2026 for the Team Testing copy. The same steps apply to pullbidlive.com at the merge, using that site's own addresses. Nothing here turns on real payments, and no step needs a code change.

Where the values are entered in Lovable: **More → Users → Auth settings → Sign In Methods**. Each provider section there shows a **callback address**; copy it exactly when a step below asks for it.

## What already exists and is reused

| Item | Value found in the project | Used for |
| --- | --- | --- |
| Apple Team ID | `F9D8V67RMY` | Apple sign-in secret |
| App ID (iOS app, TestFlight, Codemagic) | `com.pullbidlive.app` | Primary App ID the Services ID is grouped under |
| Services ID expected by the app | `com.pullbidlive.signin` | Apple "Client ID" for web sign-in |
| Site ownership files | already served by the app at `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` | Universal links for the phone apps |

No new Apple Developer membership, App ID or TestFlight/Codemagic change is needed. Codemagic and TestFlight build the phone app; web sign-in only needs the Services ID and a key.

## Part A — Google (removes "to continue to Lovable")

Today the Google button works but Google's screen names Lovable, because it uses shared credentials. Your own credentials make it say PullBid Live.

1. Open Google Cloud Console with the PullBid Live Google Workspace account and create (or pick) a project named "PullBid Live".
2. **APIs & Services → OAuth consent screen**
   - User type: External. App name: `PullBid Live`. Support email: `support@pullbidlive.com`. Logo: the official logo.
   - Authorized domains: `pullbidlive.com` and `lovable.app`.
   - Scopes: `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` only.
   - Publish the app (status "In production"). With only these three scopes Google does not require a security review; logo display can take a few days of brand verification.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**
   - Application type: Web application. Name: `PullBid Live Web`.
   - Authorized redirect URIs: paste the **callback address shown in the Google section** of Auth settings.
4. Copy the Client ID and Client Secret into **Auth settings → Google → Use your own credentials** and save.
5. Check: sign out, press **Continue with Google**. The Google screen must read "to continue to PullBid Live", and you must land back signed in.

For pullbidlive.com: repeat step 3's redirect address with the one shown in that project's Auth settings (one Google client can hold both redirect addresses).

## Part B — Apple (the button currently answers "not available yet")

1. **Apple Developer → Certificates, Identifiers & Profiles → Identifiers → App IDs → `com.pullbidlive.app`**: confirm "Sign In with Apple" is ticked (enable as a primary App ID if not).
2. **Identifiers → Services IDs**: open `com.pullbidlive.signin` (create it with exactly that identifier if it is missing; description "PullBid Live"). Tick "Sign In with Apple" → **Configure**:
   - Primary App ID: `com.pullbidlive.app`.
   - Domains and Subdomains: `project-welcome-workshop.lovable.app` (Team Testing) and `pullbidlive.com`, plus the host name of the callback address.
   - Return URLs: the **callback address shown in the Apple section** of Auth settings.
3. **Keys → +**: name "PullBid Live Sign In", tick "Sign In with Apple", choose primary App ID `com.pullbidlive.app`, register, **download the .p8 file once** and note the 10-character Key ID. If a Sign In with Apple key already exists from the phone-app work, reuse it (Apple allows a limited number of keys).
4. In Lovable: **Auth settings → Apple → Use your own credentials → Generate Secret**. Enter Team ID `F9D8V67RMY`, the Key ID, Client ID `com.pullbidlive.signin` and the contents of the .p8 file. Save the generated secret with Client ID `com.pullbidlive.signin`, then switch Apple on.
5. The secret Apple accepts lasts at most **6 months**. Put a reminder in the calendar for five months from the day it is generated, then repeat step 4.
6. Check: sign out, press **Continue with Apple**, complete Apple's screen, confirm you land back signed in. Then check "Hide My Email" once: the account must still be created.

## After both are saved

- Tell me and I will run the sign-in checks for both buttons on desktop and phone and record the result in the readiness tracker (Apple is one of the open checks).
- Staff personal codes, two-step verification and roles are not affected: social sign-in only proves who you are; staff tools still ask for the personal code.
