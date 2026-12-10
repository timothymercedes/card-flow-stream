# PULLBID LIVE — PRIVATE CALLING AND PUBLIC BROADCASTING ROADMAP

Remain in Chat Mode for this new assignment. Before implementing these changes, investigate the existing infrastructure and explain your understanding of the complete requirements below.

I want a complete, reliable communication and broadcasting system, not temporary fixes that only resolve individual error messages.

## Separate Private Calling from Public Broadcasting

Private calling and public broadcasting must operate as independent systems using the appropriate existing infrastructure.

**Private communication within Chat:**

- Direct voice calls.
- Direct video calls.
- Group voice calls.
- Group video calls.

**Public broadcasting:**

- Live Auctions.
- Flex Live.
- Seller Studio.
- OBS broadcasting.

Private calls must never create public livestreams, use public broadcasting rooms as a substitute for private calling, or appear in public Live discovery.

## Private Calling Rules

- Available exclusively to verified members.
- Voice and video calls are free.
- Maximum of eight participants, including the caller.
- Maximum call duration of 10 minutes.
- Mandatory four-hour cooldown between calls.
- Incoming calls ring for 45 seconds.
- All participants can invite additional eligible members, subject to privacy settings and participant limits.
- Member-controlled calling privacy settings.
- Floating video window while browsing PullBid Live.
- No screen sharing.
- No call recording.

These restrictions apply exclusively to private calls within Chat. They must not affect Live Auctions, Flex Live or other public broadcasting functionality.

## Call Duration and Cooldown

The 10-minute countdown begins when the first recipient successfully connects.

- Display a real-time countdown throughout the call.
- Warn participants when two minutes remain.
- Provide another warning when 30 seconds remain.
- Automatically terminate the call when the countdown reaches zero.
- Display the remaining cooldown before calling becomes available again.
- Enforce all restrictions server-side.
- Reconnecting, changing devices, adding participants, switching cameras or changing from voice to video must not reset the countdown.

The proposed four-hour cooldown applies to both incoming and outgoing calls to prevent members from bypassing the restriction by having another person initiate a call.

Explain how early termination, accidental disconnections, unanswered calls and unused calling minutes should be handled fairly.

Regular messaging and all unrelated platform functionality must remain available during the cooldown.

## Incoming Call Notification Failure

Currently, when a member initiates a video call through Messages, the recipient is not receiving the incoming call notification.

Investigate the actual cause, including real-time signaling, notification delivery, push notifications, background handling and call-session creation.

Incoming voice and video calls must notify eligible recipients when they are:

- Inside the conversation.
- Viewing another conversation.
- Browsing Marketplace, Community, Vault or any other PullBid Live page.
- Using another application.
- Running PullBid Live in the background.
- Using a locked mobile phone, where supported.

Display a professional incoming call interface containing:

- Actual caller profile picture.
- Caller username.
- Voice, video or group call identification.
- Accept and Decline buttons.
- Incoming ringtone and vibration, subject to device permissions.

When a call is accepted, declined, cancelled or expires, immediately stop ringing and remove outstanding incoming call notifications from applicable devices.

Prevent duplicate notifications, ghost calls and expired invitations.

## Direct Voice and Video Calls

Provide recognizable phone and video camera buttons inside eligible conversations.

During active calls, provide:

- Microphone mute and unmute.
- Camera on and off.
- Front and rear camera switching.
- Speaker and supported audio-output controls.
- Participant invitation.
- Real-time call countdown.
- Minimize and maximize.
- End Call.

Allow members to upgrade voice calls to video only with recipient consent.

Handle denied microphone or camera permissions gracefully.

Provide clear connecting, ringing, connected, reconnecting, busy, unavailable and disconnected states.

## Private Group Calls

Implement genuine private multiparty communication using the appropriate existing Cloudflare calling infrastructure.

Group calls must support:

- Up to eight simultaneous participants.
- Incoming notifications for invited members.
- Individual acceptance and refusal of invitations.
- Joining an ongoing call when eligible.
- Actual participant profile pictures and usernames.
- Responsive participant video grids.
- Active speaker highlighting.
- Individual microphone and camera controls.
- Participant connection status.
- Adding eligible participants during an active call.
- Leaving without disconnecting everyone else.
- Continuing the call when the original caller leaves.
- Automatically closing the call when the last participant leaves.

All participants must satisfy verification, privacy, blocking and cooldown requirements.

Prevent unauthorized access through shared links, manipulated requests or direct room identifiers.

## Floating Call Window

Members must be able to minimize an active call and continue browsing PullBid Live without disconnecting.

The floating call window must:

- Be movable within the interface.
- Display the connected participant or active speaker.
- Display the remaining call duration.
- Provide microphone, camera, expand and end-call controls.
- Remain connected during navigation between pages.
- Avoid obstructing navigation, checkout, messaging or other important controls.
- Work appropriately on desktop and mobile.

Investigate native picture-in-picture support separately from the floating window inside PullBid Live.

## Member Calling Privacy Settings

Add a dedicated Calls section within member privacy settings.

Allow members to select who can call them:

- Everyone with messaging permission.
- People they follow.
- Mutual followers.
- Accepted conversations.
- Nobody.

Provide separate controls for:

- Incoming voice calls.
- Incoming video calls.
- Group call invitations.
- Silencing incoming calls.
- Missed-call notifications.

Blocked and restricted members must not bypass privacy settings through group invitations or other calling pathways.

## Call History

Display call history directly within the applicable conversation.

Include:

- Incoming calls.
- Outgoing calls.
- Missed calls.
- Declined calls.
- Cancelled calls.
- Unanswered calls.
- Completed calls.

Display the call type, date, time and duration where applicable.

Provide a callback option that respects current verification, privacy and cooldown restrictions.

Synchronize call history across devices without duplicate records.

## Owner and Admin Communication Management

Create a dedicated Communication Management section.

Allow the Owner to monitor:

- Active private calls.
- Connected participant counts.
- Voice and video call usage.
- Average call duration.
- Failed connections.
- Technical errors.
- Bandwidth consumption.
- Estimated infrastructure costs.
- Reported calling abuse.

Allow the Owner to adjust:

- Maximum call duration.
- Cooldown duration.
- Maximum participants.
- Verification requirements.
- Maximum simultaneous calls.
- Calling availability.
- Emergency calling restrictions.

Authorized Admins may manage reported abuse and calling restrictions according to their assigned permissions.

Maintain permanent audit records of administrative changes.

Neither the Owner nor Admins should be able to secretly watch, listen to or record private calls.

## Calling Security and Abuse Prevention

- Enforce eligibility and permissions server-side.
- Use secure, short-lived connection credentials.
- Prevent unauthorized participants from joining calls.
- Prevent duplicate calls and simultaneous-call restriction bypasses.
- Prevent repeated unwanted calls and invitation spam.
- Preserve member blocking and reporting functionality.
- Prevent cooldown bypasses through device changes or account switching where reasonably detectable.
- Automatically clean up abandoned sessions and unused infrastructure resources.
- Never expose private call credentials publicly.

## Public Broadcasting — Existing Broadcast Input Error

The current error is:

"Could not set up the broadcast input."

Your investigation identified a detached Supabase function-binding issue involving:

`invokeProvisionedInput(supabase.functions.invoke, ...)`

The reported error is:

`undefined is not an object (evaluating 'this.region')`

You identified the following affected files:

- `src/routes/live.$id.tsx`
- `src/routes/showoff.tsx`
- `src/routes/sell.tsx`
- `src/routes/obs-hub.tsx`
- `src/lib/liveProvisioning.ts`

Investigate a centralized correction wherever possible using a properly bound invocation or wrapper, such as:

`(name, opts) => supabase.functions.invoke(name, opts)`

Inspect the entire codebase for other detached Supabase function calls that could produce similar failures.

Do not limit the correction to the Flex Live camera setup screen.

Preserve existing Cloudflare Stream credentials, stream security, permissions and broadcasting functionality.

Explain whether the private calling notification failure is related to this issue or has a separate root cause.

## Complete Public Broadcasting Workflow

Verify the complete broadcasting experience across Live Auctions, Flex Live, Seller Studio and OBS Hub.

The broadcasting system must properly support:

- Creating and scheduling shows.
- Camera and microphone initialization.
- Front and rear camera switching.
- Broadcast input provisioning.
- Starting a livestream.
- Actual viewer audio and video playback.
- Real-time viewer counts.
- Live chat synchronization.
- Applicable live auction functionality.
- Temporary internet interruptions.
- Reconnection and broadcast recovery.
- Ending a livestream.
- Starting another livestream after ending the previous one.
- Proper broadcast resource cleanup.
- Prevention of duplicate or abandoned Cloudflare broadcast inputs.
- Graceful handling of failed provisioning attempts.
- Desktop and mobile compatibility.

Opening the camera studio without an error is not sufficient verification.

A broadcaster must be able to successfully stream, and a separate viewer must be able to receive the actual audio and video.

## Cloudflare Infrastructure and Operating Costs

Investigate the existing Cloudflare configuration before proposing additional services.

Explain:

- Which existing Cloudflare services support private calling.
- Which existing services support public broadcasting.
- Whether the existing credentials and infrastructure are sufficient.
- Expected costs for direct voice calls.
- Expected costs for direct video calls.
- Expected costs for eight-participant group calls.
- Existing usage allowances and infrastructure limitations.
- How the 10-minute duration and four-hour cooldown affect operating costs.
- How simultaneous call limits and spending safeguards can be enforced.
- Whether additional subscriptions, services or credentials are necessary.

Do not purchase or activate additional paid services without my explicit approval.

## Native Mobile Application Requirements

Investigate whether the existing iOS and Android applications support:

- Native incoming call notifications.
- Locked-screen incoming calls.
- Background call signaling.
- Microphone and camera permissions.
- Bluetooth and audio-output handling.
- Floating video and native picture-in-picture.
- Reliable reconnection.
- Mobile camera broadcasting.
- Actual livestream audio and video playback.

Investigate the requirements for iOS CallKit and PushKit, Android native calling integrations and any necessary Capacitor plugins.

Clearly explain whether these changes require new iOS TestFlight and Android Codemagic builds.

Do not assume publishing website changes automatically enables native calling functionality.

## Functional Verification

Eventually, verify the complete private calling and public broadcasting workflows using separate test accounts and multiple devices.

Test:

- Incoming call notifications.
- Accepting and declining calls.
- Direct voice and video calls.
- Group voice and video calls.
- Participant invitations.
- Actual audio and video transmission.
- Floating call windows.
- Privacy restrictions.
- Verification eligibility.
- Countdown enforcement.
- Cooldown enforcement.
- Call history.
- Disconnections and reconnections.
- Resource cleanup.
- Public broadcast creation.
- Actual viewer playback.
- Ending and restarting broadcasts.

Clearly distinguish:

- Implemented functionality.
- Automated code checks.
- Private rehearsals.
- Browser-tested functionality.
- Physical-device-tested functionality.
- Untested or blocked functionality.

Do not describe either system as fully functional based solely on automated checks or mobile viewport previews.

## Preserve the Entire Outstanding Emergency Assignment

This roadmap supplements the complete existing emergency assignment. It does not replace, narrow or cancel any previously approved requirements.

Continue all outstanding authorized work, including:

- Homepage card sizing, content proportions and engagement controls.
- Homepage horizontal browsing, desktop arrows and mobile swiping.
- Removal of visible horizontal scrollbars.
- Platform-wide automatic content loading and browsing performance.
- Homepage discovery, navigation, ranking and duplicate prevention.
- Community announcements and compact grouped merchandise announcements.
- Independent Reels discovery and Community content separation.
- Reposts and real-time profile synchronization.
- Saved Stories, private archives and customizable Story Collections.
- Save to Profile enabled by default when creating Stories.
- Saved Story audience restrictions.
- Shared-message synchronization and GIPHY functionality.
- Canonical storefront navigation.
- Multi-category Trade functionality.
- Catalog-matched AI presentation covers while preserving mandatory authentic product photographs.
- Automatic Vault ownership across Marketplace, offers, Live, PB Hub and eligible PB Bazaar purchases.
- Duplicate ownership prevention and multiple purchased quantities.
- Tracked delivery, untracked delivery and local pickup receipt confirmation.
- Possession-based ownership and return reconciliation without activating a new returns policy.
- Vault privacy, bulk visibility management and Public Vault discovery.
- Saved Center functionality.
- Recently Sold immediately after successful payment, excluding unpaid, cancelled, fully refunded and actively disputed transactions.
- Recently Sold buyer privacy and actual final merchandise sale prices.
- Active-promotion-only Trending Marketplace.
- One free one-hour live-show boost weekly per approved seller, separate from Marketplace listing allowances.
- Complete paid, free and organic live-show ranking.
- Complete two-sided offer and counteroffer negotiations.
- Negotiation and accepted-offer payment countdowns.
- Reservation, cancellation and inventory restoration.
- Accurate itemized cart and checkout totals.
- Transparent processing fees and accurate destination-based sales tax.
- Personal six-digit staff access codes.
- Owner-approved staff code recovery.
- Owner and authorized Admin test-account management.
- Controlled real-money testing preparation.
- Previously approved historical order corrections and financial holds.
- Complete two-account functional verification.
- Desktop, mobile browser and physical mobile application verification.
- Safe temporary test-data cleanup.

Preserve all established commerce, commission, processing fee, payout, shipping, privacy and security policies.

Preserve the established $0.80 shipping charge.

## Historical Order Safeguards

Preserve the audited corrections for:

- PB-001005
- PB-001015
- PB-001069

Keep PB-001000 and PB-001045 unchanged pending financial reconciliation.

Do not alter historical financial evidence or remove audit records.

## Controlled Real-Money Testing

Preserve the designated test accounts:

- Owner account as seller.
- @TheOnePieceShop as authorized test buyer.
- @MeekM as authorized test buyer.

Preserve Owner and authorized Admin dashboard management of test accounts.

Continue preparing controlled live-money testing, accurate Stripe Tax configuration and adjustable temporary testing limits.

Do not activate real charges without my explicit approval.

Do not allow pending tax registrations, delivery addresses or financial configuration to interrupt unrelated authorized work.

## Production Restrictions

Keep the following disabled:

- Real charges.
- Public seller sales.
- Company Protection Reserve.
- Rewards.

Do not publish.

## Required Response Before Implementation

Explain your understanding of the entire private calling and public broadcasting roadmap in your own words.

Identify:

- What already exists.
- What is currently broken.
- What is missing.
- What can be corrected using existing infrastructure.
- What requires native mobile development.
- What requires additional credentials or services.
- Expected operating costs.
- Technical limitations.
- Your proposed implementation approach.
- How the complete functionality will be verified.

Explain how you will complete this as one unified project without compromising existing functionality.

Do not divide this assignment into separate numbered stages, phases or work orders.

Remain in Chat Mode for the new calling and broadcasting roadmap until I explicitly approve implementation.

Continue all unrelated previously authorized emergency work.

Do not publish.