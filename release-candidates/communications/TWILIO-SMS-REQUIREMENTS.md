# Text-message (SMS) alerts: what is needed (nothing connected, nothing paid)

Status Dec 5 2026: no Twilio connection exists for this workspace or project. The app's SMS sender (src/server/sms.server.ts) returns
"not configured" and sends nothing until all three items below exist. Members' SMS choices default to off.

## What the app needs
| Item | Where it comes from |
| --- | --- |
| Twilio connection (provides TWILIO_API_KEY to the server) | Lovable connector "Twilio", linked to this project. Created from a Twilio API Key SID + Secret and the Account SID |
| TWILIO_FROM_NUMBER | Project secret: the approved sending number in +1XXXXXXXXXX form |
| LOVABLE_API_KEY | Already present |

## What Twilio needs from the business (US numbers: A2P 10DLC)
1. Paid Twilio account (trial accounts can only text verified numbers).
2. Customer Profile in Trust Hub: legal business name, EIN, business type, registered address, website, an authorized contact (name, title, email, phone).
3. Brand registration. Low-Volume Standard fits under about 6,000 texts a day; Standard for more; Sole Proprietor only when there is no EIN.
4. Campaign registration (use case "Account Notification" / mixed): description, two to five sample messages, how members opt in
   (the Settings → Notifications text-message switch, with a screenshot), opt-out wording (STOP), help wording (HELP),
   links to the Privacy Policy and Terms that mention text messages. Campaigns are manually vetted; sending is blocked until approved.
5. A US local (10DLC) number attached to a Messaging Service that carries the approved campaign. A toll-free number with toll-free
   verification is the alternative route.
6. Turn on SMS Pumping Protection and limit SMS Geo Permissions to the countries actually served before any production traffic.

## Costs (pass-through registration fees per Twilio's help pages, Dec 2026; confirm on Twilio before paying)
- Brand registration: $4.50 once. Standard brand secondary vetting: $41.50 once.
- Campaign verification: $15 once per campaign. Campaign fee: about $1.50–$10 per month depending on use case ($2 Sole Proprietor).
- Phone number rental and per-message Twilio price plus carrier surcharges per text segment (see Twilio's US SMS pricing page).
Sources: https://help.twilio.com/articles/1260803965530-Pricing-and-Fees-for-A2P-10DLC-Service ,
https://help.twilio.com/articles/11587910480155-A2P-10DLC-Campaign-Vetting-FAQ ,
https://www.twilio.com/docs/trust-hub/registrations/a2p-10dlc-brand

## Still to build or decide before SMS can be switched on (all need owner approval)
- Phone number collection and verification by one-time code, and a recorded opt-in time per member (consent proof for the campaign).
- Inbound STOP/HELP handling recorded against the member (Twilio blocks after STOP by default; the app should mirror it).
- A daily per-member cap and which events may ever text (suggested: private messages and order problems only).
- Non-US members: per-country sender rules differ; start US-only.
