# Printable untracked letter postage — investigation (Dec 19 2026)

Status: investigation only. Nothing purchased, no account opened, no subscription started. The Seller Stamp Credit is NOT adopted; the buyer's shipping payment on envelope orders stays unassigned until the Owner decides.

## Correction of the earlier note
The note of Dec 19 00:46 UTC said printable letter postage needed a per-seller subscription of about $18–$35 a month and special hardware. That was not sourced and should not be relied on. What the providers' own pages say is below.

## What was read (provider pages, Dec 19 2026)
| Provider | Letter postage by API | Account model | Source |
| --- | --- | --- | --- |
| Shippo (current provider) | Its USPS service list names packages only (Ground Advantage, Priority, Express, Parcel Select, international). Its own article says letters and large envelopes "still go First-Class Mail", which it does not list as a service it sells. | One platform account (already in use) | https://goshippo.com/carriers/usps-api , https://goshippo.com/shipping/usps-first-class-package-service |
| EasyPost | Lists USPS predefined packages "Card", "Letter" and "Flat"; these need no dimensions. A public example buys a one-ounce letter stamp by creating a shipment with predefined package "Letter". | One EasyPost account with a prepaid wallet; the sender address is given per shipment. | https://docs.easypost.com/docs/carrier-metadata , https://support.easypost.com/hc/en-us/articles/17409498201869-USPS-Support-and-FAQs , https://documenter.getpostman.com/view/9579541/SzezbWdw |
| Stamps.com / Endicia API | States that First-Class Mail letters and large envelopes remain available through its API. Says it offers models where "the end-user is not a direct Stamps.com customer but rather purchases and prints postage through the integrator" (arranged with their developer team). | Either each seller has a Stamps.com account, or an integrator arrangement | https://developer.stamps.com/rest-api/reference/serav1.html , https://developer.stamps.com/soap-api/reference/swsimv135.html |
| Stamps.com retail plans | $14.99, $29.99 and $49.99 a month. These are per account, so they would apply per seller only if each seller had to hold their own account. | Per account | https://www.stamps.com/pricing/ |

## Answers to the Owner's questions
- One centralized account for many sellers and origin addresses: EasyPost's model (one account, sender address per shipment) fits this on paper. Stamps.com says an integrator model exists but its terms are not published.
- Per platform or per seller cost: the Stamps.com retail prices are per account. EasyPost's per-label fee and any platform minimum were NOT confirmed in this investigation.
- Tracking: letter postage carries no tracking with any provider.

## Not checked (must be confirmed before any decision)
- EasyPost's price per letter label, monthly minimums, and whether its terms allow a marketplace to buy letter postage for third-party sellers.
- Whether letter postage must be mailed on the printed date and from the printed ZIP code, and what happens to unused postage (refund rules).
- Printer and envelope requirements for the printed indicia.
- Whether Shippo can enable letters on request.
- The current price of a one-ounce USPS stamp.

## Alternatives if printable postage is not practical (for approval, none built)
1. Seller uses their own stamp; the buyer's shipping payment is passed to the seller on mailing confirmation (the earlier "Seller Stamp Credit").
2. Seller uses their own stamp; the buyer's payment is refunded to the buyer when no postage is bought.
3. Envelope option removed; every order ships tracked at the carrier rate.
4. Envelope kept only for sellers who accept that they are not reimbursed, with that stated before they list.

## $0.78 and $0.80
- $0.80 is the amount buyers are charged: the Owner's rule for one or two raw cards (`CARD_START_CENTS = 80`).
- $0.78 appears only on the seller's side: it is the default "stamp price" in the seller's envelope settings and was shown on the seller's rate button. It was never charged to anyone.
- There is no $0.02 buffer in the code. The earlier description of one was wrong. Card processing is charged to the buyer separately on the whole payment ($0.41 on PB-001079), so nothing is duplicated.
- On PB-001079 the buyer paid $0.80 for shipping, no postage was bought, and the whole $0.80 is unassigned.
