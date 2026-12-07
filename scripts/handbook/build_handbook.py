"""Builds the PullBid Live Master Handbook PDF (internal team document).
Run: python3 scripts/handbook/build_handbook.py /mnt/documents/<name>.pdf
Content is a snapshot written by hand from verified app rules; it is not imported by the app."""
import re, sys, hashlib
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER
from reportlab.platypus import (BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, PageBreak,
                                Table, TableStyle, KeepTogether, NextPageTemplate, CondPageBreak)
from reportlab.platypus.tableofcontents import TableOfContents
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

VERSION = "1.2"
DATE = "December 7, 2026"
TITLE = "Master Platform, Operations & Team Handbook"
FD = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", FD + "DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("DVB", FD + "DejaVuSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("DVI", FD + "DejaVuSans-Oblique.ttf"))
pdfmetrics.registerFont(TTFont("DVBI", FD + "DejaVuSans-BoldOblique.ttf"))
pdfmetrics.registerFontFamily("DV", normal="DV", bold="DVB", italic="DVI", boldItalic="DVBI")

NAVY = colors.HexColor("#0B1420"); INK = colors.HexColor("#16202C"); EM = colors.HexColor("#12A679")
EMD = colors.HexColor("#0B7A58"); SOFT = colors.HexColor("#EEF8F4"); LINE = colors.HexColor("#D5DCE3")
ALT = colors.HexColor("#F6F8FA"); MUTE = colors.HexColor("#5B6875"); WARN = colors.HexColor("#FFF4E5")
W, H = letter; M = 54; CW = W - 2 * M

STATUS = {"ACTIVE": "#0B7A58", "TEST ONLY": "#B26A00", "PREPARED – NOT ACTIVE": "#6B4FBB", "PARTIAL": "#C2570C",
          "NOT IN USE YET": "#4A6078", "NOT CONFIGURED": "#8A5A00", "NOT IMPLEMENTED": "#B42318",
          "UNVERIFIED": "#9A3412", "PUBLISHED": "#1D4ED8", "INTERNAL": "#374151", "PROPOSED": "#7C3AED",
          "CORRECTED IN 1.1": "#0E7490"}

def esc(s):
    s = re.sub(r"&(?!amp;|lt;|gt;|#\d+;)", "&amp;", s)
    def rep(m):
        k = m.group(1)
        return '<font name="DVB" size="7.5" color="%s">%s</font>' % (STATUS[k], k) if k in STATUS else m.group(0)
    return re.sub(r"\{([A-Z0-9 .–]+)\}", rep, s)

def PS(name, **k):
    base = dict(fontName="DV", fontSize=9.5, leading=13.6, textColor=INK)
    base.update(k); return ParagraphStyle(name, **base)
st_body = PS("body", spaceAfter=6)
st_bul = PS("bul", leftIndent=13, bulletIndent=2, spaceAfter=3)
st_num = PS("num", leftIndent=16, bulletIndent=0, spaceAfter=3)
st_kick = PS("kick", fontName="DVB", fontSize=8.5, textColor=EM, spaceAfter=3, leading=11)
st_ch = PS("ch", fontName="DVB", fontSize=21, leading=26, textColor=NAVY, spaceAfter=12)
st_h2 = PS("h2", fontName="DVB", fontSize=12.5, leading=16, textColor=NAVY, spaceBefore=10, spaceAfter=5)
st_h3 = PS("h3", fontName="DVB", fontSize=10, leading=13.5, textColor=EMD, spaceBefore=6, spaceAfter=3)
st_cell = PS("cell", fontSize=8.3, leading=11.2)
st_cellb = PS("cellb", fontName="DVB", fontSize=8.3, leading=11.2)
st_head = PS("head", fontName="DVB", fontSize=8.3, leading=11, textColor=colors.white)
st_note = PS("note", fontSize=8.8, leading=12.4)
st_flow = PS("flow", fontSize=8, leading=10.4, alignment=TA_CENTER)
st_arrow = PS("arrow", fontName="DVB", fontSize=12, leading=13, alignment=TA_CENTER, textColor=EM)
st_toc0 = PS("toc0", fontName="DVB", fontSize=9.6, leading=14, spaceBefore=5)
st_toc1 = PS("toc1", fontSize=8.8, leading=12.6, leftIndent=14, textColor=MUTE)

S = []
def sp(h=6): S.append(Spacer(1, h))
def p(text): S.append(Paragraph(esc(text), st_body))
def b(items):
    for i in items: S.append(Paragraph(esc(i), st_bul, bulletText="•"))
    sp(3)
def n(items):
    for k, i in enumerate(items, 1): S.append(Paragraph(esc(i), st_num, bulletText="%d." % k))
    sp(3)
def _keep(fl):
    """Keep a block whole, together with the heading just before it."""
    if S and (getattr(S[-1], "_toc", None) is not None or getattr(S[-1], "style", None) is st_h3):
        fl = [S.pop()] + fl
    S.append(KeepTogether(fl))
def _mark(par, level, text):
    par._toc = (level, re.sub(r"\s*\{[^}]+\}", "", text)); return par
def front(title):
    S.append(PageBreak()); S.append(_mark(Paragraph(esc(title), st_ch), 0, title))
def chapter(num, title):
    S.append(PageBreak()); S.append(Paragraph("CHAPTER %d" % num, st_kick))
    S.append(_mark(Paragraph(esc(title), st_ch), 0, "Chapter %d  %s" % (num, title)))
def appendix(letter_, title):
    S.append(PageBreak()); S.append(Paragraph("APPENDIX %s" % letter_, st_kick))
    S.append(_mark(Paragraph(esc(title), st_ch), 0, "Appendix %s  %s" % (letter_, title)))
def h2(text):
    S.append(CondPageBreak(96)); S.append(_mark(Paragraph(esc(text), st_h2), 1, text))
def h3(text): S.append(CondPageBreak(50)); S.append(Paragraph(esc(text), st_h3))
def t(head, rows, widths, first_bold=True, keep=None, compact=False):
    data = [[Paragraph(esc(c), st_head) for c in head]]
    for r in rows:
        data.append([Paragraph(esc(c), (PS("compact", fontName="DVB" if j == 0 and first_bold else "DV", fontSize=8, leading=10) if compact else (st_cellb if j == 0 and first_bold else st_cell))) for j, c in enumerate(r)])
    tot = float(sum(widths))
    tb = Table(data, colWidths=[CW * w / tot for w in widths], repeatRows=1)
    tb.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, ALT]),
        ("LINEBELOW", (0, 0), (-1, -1), 0.5, LINE), ("BOX", (0, 0), (-1, -1), 0.6, LINE),
        ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    if (len(rows) <= 9) if keep is None else keep: _keep([tb, Spacer(1, 9)])
    else: S.append(tb); sp(9)
def note(title, text, warn=False):
    body = [Paragraph("<b>%s</b>" % esc(title), st_note), Paragraph(esc(text), st_note)]
    tb = Table([[body]], colWidths=[CW])
    tb.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), WARN if warn else SOFT),
        ("LINEBEFORE", (0, 0), (0, -1), 3, colors.HexColor("#D97706") if warn else EM),
        ("LEFTPADDING", (0, 0), (-1, -1), 11), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
    _keep([tb, Spacer(1, 9)])
def flow(steps):
    cells, widths = [], []
    aw = 16; bw = (CW - aw * (len(steps) - 1)) / len(steps)
    for i, s in enumerate(steps):
        if i: cells.append(Paragraph("→", st_arrow)); widths.append(aw)
        cells.append(Paragraph(esc(s), st_flow)); widths.append(bw)
    tb = Table([cells], colWidths=widths)
    style = [("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 8),
             ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4)]
    for i in range(0, len(cells), 2):
        style += [("BACKGROUND", (i, 0), (i, 0), SOFT), ("BOX", (i, 0), (i, 0), 0.8, EM)]
    for i in range(1, len(cells), 2):
        style += [("LEFTPADDING", (i, 0), (i, 0), 0), ("RIGHTPADDING", (i, 0), (i, 0), 0)]
    tb.setStyle(TableStyle(style)); _keep([tb, Spacer(1, 10)])

class Doc(BaseDocTemplate):
    def afterFlowable(self, fl):
        if hasattr(fl, "_toc"):
            level, text = fl._toc
            key = "k" + hashlib.md5(text.encode()).hexdigest()[:12]
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(text, key, level, closed=(level == 0))
            self.notify("TOCEntry", (level, text, self.page, key))

class NumCanvas(canvas.Canvas):
    def __init__(self, *a, **k):
        super().__init__(*a, **k); self._saved = []
    def showPage(self):
        self._saved.append(dict(self.__dict__)); self._startPage()
    def save(self):
        total = len(self._saved)
        for i, state in enumerate(self._saved):
            self.__dict__.update(state)
            if i > 0: self._chrome(i + 1, total)
            super().showPage()
        super().save()
    def _chrome(self, page, total):
        self.saveState()
        self.setFont("DVB", 7.6); self.setFillColor(NAVY); self.drawString(M, H - 34, "PULLBID LIVE")
        self.setFont("DV", 7.6); self.setFillColor(MUTE); self.drawString(M + 62, H - 34, TITLE)
        self.drawRightString(W - M, H - 34, "Confidential — internal team use")
        self.setStrokeColor(EM); self.setLineWidth(1); self.line(M, H - 40, W - M, H - 40)
        self.setStrokeColor(LINE); self.setLineWidth(0.5); self.line(M, 40, W - M, 40)
        self.drawString(M, 28, "Version %s · %s" % (VERSION, DATE))
        self.drawRightString(W - M, 28, "Page %d of %d" % (page, total))
        self.restoreState()

def cover(c, doc):
    c.saveState()
    c.setFillColor(NAVY); c.rect(0, 0, W, H, fill=1, stroke=0)
    c.setFillColor(EM); c.rect(0, H - 14, W, 14, fill=1, stroke=0); c.rect(M, 470, 70, 5, fill=1, stroke=0)
    c.setFillColor(colors.white); c.setFont("DVB", 44); c.drawString(M, 560, "PULLBID LIVE")
    c.setFont("DVB", 19); c.drawString(M, 520, "MASTER PLATFORM, OPERATIONS")
    c.drawString(M, 495, "& TEAM HANDBOOK")
    c.setFont("DV", 11.5); c.setFillColor(colors.HexColor("#C9D4DE"))
    c.drawString(M, 440, "The multi-category marketplace and live-commerce platform")
    c.drawString(M, 422, "For the platform owner, administrators, moderators and customer support")
    x = M
    for label in ["Marketplace", "Live", "PB Store / TCG NEGOTIATOR", "PB Bazaar"]:
        wd = pdfmetrics.stringWidth(label, "DVB", 9) + 22
        c.setStrokeColor(EM); c.setFillColor(colors.HexColor("#13202E")); c.roundRect(x, 368, wd, 24, 12, fill=1, stroke=1)
        c.setFillColor(colors.white); c.setFont("DVB", 9); c.drawString(x + 11, 376, label); x += wd + 8
    c.setFillColor(EM); c.setFont("DVB", 13); c.drawString(M, 300, "Version %s  ·  %s" % (VERSION, DATE))
    c.setFillColor(colors.HexColor("#C9D4DE")); c.setFont("DV", 9.5)
    c.drawString(M, 280, "Replaces Version 1.0. Corrections are merged into their chapters; see Revision History.")
    c.setStrokeColor(colors.HexColor("#2A3A4B")); c.line(M, 110, W - M, 110)
    c.setFont("DVB", 9); c.setFillColor(colors.white); c.drawString(M, 92, "Confidential — internal team use only. Do not share outside PullBid Live.")
    c.setFont("DV", 8.5); c.setFillColor(colors.HexColor("#9FB0C0"))
    c.drawString(M, 76, "Describes the platform as reviewed on %s. Unfinished features are labeled as such." % DATE)
    c.restoreState()

# ======================================================================= CONTENT
S.append(NextPageTemplate("body")); S.append(PageBreak())
S.append(Paragraph("Contents", st_ch))
toc = TableOfContents(); toc.levelStyles = [st_toc0, st_toc1]; toc.dotsMinLevel = 0
S.append(toc)

front("How to read this handbook")
p("This handbook describes how PullBid Live works today, based on a review of the app's pages, its rules, its stored settings and its connected services on December 1, 2026. Version 1.1 merges the corrections from the Version 1.0 audit into the chapters they belong to.")
p("Every rule carries one of these labels so the team never mistakes a plan for a working feature:")
t(["Label", "Meaning"], [
 ["{ACTIVE}", "Built and switched on. The rule was read directly from the running app's rules or stored settings."],
 ["{TEST ONLY}", "Built, but only works with test payments or in the preview copy of the site. It does not affect real customers."],
 ["{PREPARED – NOT ACTIVE}", "Written and tested separately, but deliberately not switched on. It waits for the owner's approval."],
 ["{PARTIAL}", "Some of it works; an important part is missing or unconfirmed."],
 ["{NOT IN USE YET}", "The tool exists but has no real activity or no staff assigned yet."],
 ["{NOT CONFIGURED}", "The feature is built but the outside service it needs has not been connected."],
 ["{NOT IMPLEMENTED}", "The app does not do this. Do not promise it to customers."],
 ["{UNVERIFIED}", "Could not be confirmed during this review. Treat as unknown until checked."],
 ["{PUBLISHED}", "Wording that customers can read on the site's legal pages."],
 ["{INTERNAL}", "A team procedure that customers do not see."],
 ["{PROPOSED}", "A suggestion in this handbook. It is not a rule until the owner adopts it."],
], [26, 74])
note("PullBid Live is a multi-category business",
     "PullBid Live sells far more than trading cards. Marketplace and Live cover ten departments, from vehicles and electronics to fashion and tools. Trading-card rules in this handbook apply only where they are marked as such: the Trading Cards & Collectibles department, PB Store / TCG NEGOTIATOR, and the Vault.")
note("Rules that have not met a real order yet",
     "The platform is at an early stage. No order has been paid under the current fee, payout and shipping rules, no dispute has been filed and no appeal has been made. The rules below were read from the app and its stored rules; they have been tested, but not yet exercised by a real customer transaction.", warn=True)

h2("Revision history")
t(["Version", "Date", "What changed"], [
 ["1.0", "December 1, 2026", "First edition."],
 ["1.1", "December 1, 2026", "Corrections from the Version 1.0 audit merged into their chapters (listed below)."],
], [12, 22, 66])
t(["#", "Correction in Version 1.1", "Where"], [
 ["1", "PullBid Live is presented as a multi-category marketplace and live-commerce platform. Card-only wording was removed from platform-wide sections and kept only for PB Store / TCG NEGOTIATOR, the collectibles department and the Vault.", "Cover, Ch. 1, 3, 4, 5, 9, Glossary"],
 ["2", "Seller payouts: 10% at first, 30% at 50 lifetime deliveries, 70% at 75, 95% at 100. The last 5% stays reserved. No time-based release. Previously marked unverified.", "7.3, 8.7, 17"],
 ["3", "Dispute appeals: the full policy is documented. Buyer and seller may each appeal up to three times; two different administrators, then the owner. Previously marked unverified.", "10.4, SOP 11, 15"],
 ["4", "Introductory 3% seller offer: active, but only for sellers that staff enroll in the Admin portal. Previously marked partial.", "8.1, 12.3, 18"],
 ["5", "Dispute filing limits (7 days / 30 days) are a published policy. The app does not reject late disputes by itself.", "10.1"],
 ["6", "Live shipping deadline: 3 business days for every paid order, live wins included, with the reminder, late flag and 72-hour cancellation.", "3.5, 7.2, 15.3"],
 ["7", "Sales tax: collected by the platform at checkout. The Seller Agreement no longer says sellers collect it.", "3.5, 8.1, 15.1"],
 ["8", "Legal pages: fee, commission, shipping, tax, payout and appeal wording corrected in the working copy; goes live at the next publish.", "15.1, 19.1"],
 ["9", "Card shipping moved after general shipping and scoped to trading cards.", "9.1, 9.2"],
 ["10", "New findings from this review: automatic late cancellation does not return the buyer's money by itself; dispute appeals have rules but no screens; a second late-shipping check exists.", "7.2, 10.4, 19.1"],
], [6, 68, 26], first_bold=False)

S.append(PageBreak())
h2("Platform snapshot on December 1, 2026")
t(["Item", "Count", "Note"], [
 ["Member accounts", "16", "Early-stage platform."],
 ["Staff accounts", "1 owner, 3 admins", "No moderator or support accounts exist yet. Those workspaces are built but {NOT IN USE YET}."],
 ["Marketplace listings (non-demo)", "9", "Across the ten departments."],
 ["PB Store products", "0", "The store is built; no products have been posted. {NOT IN USE YET}"],
 ["PB Bazaar products", "4,955 published · 627 draft · 158 paused", "One store: PB Bazaar Direct (active)."],
 ["PB Bazaar orders", "3", "Bazaar checkout is test-payment only."],
 ["Marketplace / Live orders", "7", "Only one has ever been paid (May 2026, before the current rules; later cancelled)."],
 ["Live streams", "90", "86 ended; 4 demo streams are still marked live (Chapter 19)."],
 ["Disputes filed", "0", "The dispute and appeal process has never handled a real case."],
 ["Support tickets", "1", ""],
], [30, 28, 42])

# ----------------------------------------------------------------------- 1
chapter(1, "Platform Overview")
h2("1.1 What PullBid Live is")
p("PullBid Live is a mobile-first, multi-category marketplace and live-commerce platform. Members buy and sell almost any kind of merchandise — vehicles, electronics, tools, fashion, home goods, sports gear, gaming, business equipment, music and collectibles — through listings and through live video shows with real-time auctions. The public address is pullbidlive.com.")
p("Trading cards and collectibles are one department among ten, plus a dedicated company division (PB Store / TCG NEGOTIATOR). They are not the focus of the platform as a whole.")
h2("1.2 The divisions")
t(["Division", "What it is", "Who sells", "How people buy", "Status"], [
 ["PullBid Live", "The overall platform: one account, one sign-in, shared safety, payments and shipping across every division.", "—", "—", "{ACTIVE}"],
 ["Marketplace", "Multi-category buyer-and-seller marketplace across ten departments.", "Approved member sellers.", "Buy Now, cart, Make an Offer, timed auctions. A listing may enable several at once.", "{ACTIVE}"],
 ["Live", "Multi-category livestream shopping: real-time auctions, instant-win prices, pre-bids, giveaways and tips. Flex rooms are social rooms with no selling.", "Approved sellers / hosts.", "Live bids and instant-win.", "{ACTIVE}"],
 ["PB Store / TCG NEGOTIATOR", "The dedicated trading-card and TCG collectibles division, run by the company. The app labels it “PB Store”.", "Owner and admins only.", "Fixed price only: Buy Now and cart.", "{NOT IN USE YET}"],
 ["PB Bazaar", "Separate multi-store retail marketplace for a broad range of consumer products sourced from suppliers. One store today: PB Bazaar Direct.", "The company, through suppliers.", "Fixed price only: Buy Now and cart.", "{TEST ONLY} payments"],
 ["Vault", "A member's record of their collectibles, with scanning, values, set tracking and trading.", "—", "Not a store. Items can be offered for trade.", "{ACTIVE}"],
 ["Community", "Feed, posts, stories, follows, messages, communities, quests, rewards and the Arena game.", "—", "—", "{ACTIVE}"],
 ["Seller Hub", "The seller's tools: listing, bulk listing, orders, shipping, payouts, insights, live shows.", "—", "—", "{ACTIVE}"],
], [15, 31, 15, 21, 18])
note("Rule that must never be broken",
     "Marketplace, PB Store / TCG NEGOTIATOR and PB Bazaar are kept separate. Marketplace means member listings. PB Bazaar means supplier-sourced products. PB Store and PB Bazaar never allow bids, auctions or offers; the app refuses them even if someone tries. Marketplace and Live fees and commissions never apply to PB Store or PB Bazaar.")
p("The name TCG NEGOTIATOR is the owner's name for the PB Store division. It does not appear on the site today; screens and addresses say “PB Store”.")
h2("1.3 How the business earns money")
t(["Income", "Rule in the app", "Status"], [
 ["Marketplace buyer fee", "None. Buyers pay no Marketplace platform fee at any order size (removed by the owner on December 7, 2026).", "{ACTIVE}"],
 ["Live buyer fee", "2% of the items, capped at $5.00, on a buyer's first 5 paid transactions in a stream. $0 from the 6th.", "{ACTIVE}"],
 ["Seller commission", "5% on the first $500 a seller sells in a week, 8% above that. Week starts Monday 12:00 am Eastern.", "{ACTIVE}"],
 ["Tips and shoutouts", "The platform keeps 10% of each tip; the host receives the rest.", "{ACTIVE}"],
 ["Listing boosts", "Paid promotion packages from $2 to $15 (Chapter 8).", "{ACTIVE}"],
 ["Stream promotion", "Fixed packages of $1, $5, $10, $25 or $50. What each package buys was not confirmed.", "{UNVERIFIED}"],
 ["International processing", "4% when buyer or seller is outside the USA.", "{ACTIVE}"],
 ["PB Bazaar margin", "Supplier cost plus markup, with a minimum profit per item (Chapter 5).", "{TEST ONLY}"],
 ["PB Store sales", "Direct sales of company stock.", "{NOT IN USE YET}"],
], [24, 58, 18])
h2("1.4 How the divisions work together")
flow(["Seller lists an item on Marketplace or queues it for a Live show", "Buyer pays at checkout", "Seller ships within 3 business days", "Delivery is confirmed", "Seller's earnings release by payout level"])
b(["One account works everywhere: the same person can buy, sell, collect and post.",
   "Seller ratings, badges and delivery history follow the seller across Marketplace and Live, whatever they sell.",
   "For collectibles, a Vault item can be turned into a listing, a live-show item or a trade offer without retyping it.",
   "PB Store / TCG NEGOTIATOR and PB Bazaar have their own products and orders and never mix with member listings."])

# ----------------------------------------------------------------------- 2
chapter(2, "User Accounts & Registration")
h2("2.1 Creating an account")
t(["Method", "How it works", "Status"], [
 ["Email and password", "Standard sign-up with a password-reset page.", "{ACTIVE}"],
 ["Google sign-in", "Web and mobile app client details are stored.", "{ACTIVE}"],
 ["Apple sign-in", "Service details are stored.", "{ACTIVE}"],
 ["Passkeys", "Sign in with a fingerprint, face or device PIN instead of a password. Each one-time challenge is tied to the site address and expires.", "{ACTIVE}"],
 ["Bot check", "A Cloudflare Turnstile check protects sign-up and other sensitive forms.", "{ACTIVE}"],
 ["Beta access gate", "Invite and access-request tools exist (Admin → Beta Invites). Whether the gate is currently blocking new visitors was not confirmed.", "{UNVERIFIED}"],
 ["Welcome message", "A one-time welcome message from the official @pullbidlive account, plus a welcome email.", "{ACTIVE}"],
], [24, 58, 18])
h2("2.2 Agreements every member must accept")
p("Before bidding, buying or selling, a member must confirm they are 18 or older and accept the Terms of Service, Community Guidelines and Important Notice (current required version: 1.2). If the version changes, members are asked again. Sellers and live hosts must also accept the Seller Agreement (version 1.0). Admins can force a seller to re-accept.")
p("The wording of four legal pages was corrected on December 1, 2026 (Chapter 15). The version numbers were not raised, so members are not yet asked to accept the corrected wording again. That is an owner decision (Chapter 19).")
h2("2.3 Profiles and settings")
b(["Personal profile at pullbidlive.com/@username: social identity, posts, photos. Visitor viewing is controlled by a release switch whose current value was not readable. {UNVERIFIED}",
   "Seller storefront at /seller/username: Shop, Trade, Live Shows, Reviews, Sold, About. Commerce only.",
   "Profile pictures enlarge when tapped; usernames link to the profile.",
   "Settings sections: Language, Interests, Accessibility, Seller (sellers only), Account, Shipping address, Notifications, Privacy, Payment, Tutorials.",
   "Account deletion: Settings → Account → Delete account, type DELETE to confirm. Email requests go to privacy@pullbidlive.com and are handled within 30 days. Completed transactions and security logs are kept as the law requires. {PUBLISHED}"])
h2("2.4 Account security and recovery")
b(["Password reset by email. {ACTIVE}",
   "Two-step sign-in with an authenticator app. Required for staff tools; also offered on the Profile and Payouts screens. {ACTIVE}",
   "Each sign-in records an app-made device ID, approximate country and a scrambled form of the network address. No phone serial numbers are collected. {ACTIVE}",
   "Staff must never ask a member for a password or a two-step code. {PROPOSED}"])
h2("2.5 Roles, permissions and badges")
t(["Role", "What they can open", "People today"], [
 ["Owner", "Everything, including Revenue, Finance and the Private Access Log.", "1"],
 ["Admin", "All admin tools except Revenue and the Private Access Log.", "3"],
 ["Moderator", "Reports, moderation reports, Verifications, Support, Order Lookup.", "0"],
 ["Support", "Support inbox and Order Lookup only.", "0"],
 ["Member (user)", "Buying, collecting, community. Selling after approval.", "all others"],
], [20, 62, 18])
p("Roles are stored separately from profiles so nobody can give themselves a role by editing their profile. The owner's revenue figures are hidden from every other role.")
t(["Badge", "How it is earned", "Status"], [
 ["Staff badge", "Shown for owner, admin, moderator and support accounts.", "{ACTIVE}"],
 ["Verified", "Identity confirmed. On its own this is not a seller rating.", "{ACTIVE}"],
 ["Approved Seller", "Approved to sell on PullBid Live.", "{ACTIVE}"],
 ["Trusted Seller", "Earned automatically: 25 or more delivered orders, 95% or better fulfillment, low cancellations, no open disputes. Re-checked every day and removed automatically if the seller falls below. Admins can review it under Seller Badges.", "{ACTIVE}"],
], [20, 62, 18])
h2("2.6 Becoming a seller")
flow(["Accept Seller Agreement", "Complete identity check with Stripe", "Request verification", "Admin approves in Verifications", "Seller tools unlock"])
b(["The identity check (legal name, date of birth, ID) is done directly with Stripe, the payment company. PullBid Live does not store ID documents. {ACTIVE}",
   "Selling, payouts and going live stay locked until Stripe confirms the account can take payments and receive payouts. {ACTIVE}",
   "An admin can approve, deny or require re-verification, with a reason. {ACTIVE}",
   "The published agreement also mentions phone and selfie verification. Whether the app enforces those two steps was not confirmed. {UNVERIFIED}",
   "An approved seller may sell in any Marketplace department and in live shows."])

# ----------------------------------------------------------------------- 3
chapter(3, "Marketplace & Shopping")
p("Marketplace is the multi-category buyer-and-seller marketplace. Members list their own items; other members buy them at a fixed price, by offer or at auction.")
h2("3.1 Departments")
t(["#", "Department", "#", "Department"], [
 ["1", "Automotive", "6", "Home & Furniture"],
 ["2", "Electronics", "7", "Sports & Outdoors"],
 ["3", "Tools & Equipment", "8", "Gaming"],
 ["4", "Trading Cards & Collectibles", "9", "Business & Industrial"],
 ["5", "Fashion", "10", "Music & Entertainment"],
], [8, 42, 8, 42], first_bold=False)
p("The app has exactly these ten departments, each with its own shopping page. No department is the “main” one. Earlier planning notes mention eleven; only ten exist in the app. {ACTIVE}")
h2("3.2 Listings")
b(["Every listing that can be bought needs 2 to 10 real photos of the actual item. {ACTIVE}",
   "AI-made images can never be used on a listing or a live-show item. (They are allowed only inside the Vault, labeled.) {ACTIVE}",
   "Conditions for general goods: New, Like new, Good, Fair, For parts. Trading cards use NM, LP, MP, Damaged.",
   "Bulk listing creates separate listings, one per item. {ACTIVE}",
   "Vehicle listings show only a masked VIN publicly and go through an admin vehicle review. {ACTIVE}",
   "New listings are screened for off-platform payment wording and other risks; flagged ones go to a staff review queue. {ACTIVE}",
   "Sellers manage listings under My Listings."])
h2("3.3 Ways to buy")
t(["Method", "How it works", "Status"], [
 ["Buy Now", "Immediate purchase at the listed price through the on-site card form.", "{ACTIVE}"],
 ["Cart", "Items from several sellers; checkout is grouped by seller so each seller ships one package.", "{ACTIVE}"],
 ["Make an Offer", "Buyer offers a price and picks how long it stays open: 1, 2, 6, 12 or 24 hours. Expired offers close automatically (checked every 5 minutes). An accepted offer becomes one unpaid order at the offer price, paid through normal checkout.", "{ACTIVE}"],
 ["Timed auction", "Bids are binding. Buyers are alerted when an auction they follow is ending. A rule adding 60 seconds when a bid lands in the last 30 seconds was found in an older change; its current behavior was not confirmed.", "{PARTIAL}"],
 ["Trade", "Collectibles marked open for trade can be exchanged through PB Trade (Chapter 6).", "{ACTIVE}"],
 ["Coupons", "A coupon lowers the item price before checkout.", "{ACTIVE}"],
], [20, 62, 18])
note("First winner closes the listing", "When a listing allows several buying methods, the first completed purchase, accepted offer or winning bid closes it. The app, not the screen, decides who won and refuses later bids, offers and orders.")
h2("3.4 Search and discovery")
b(["Search across all departments, with filters such as brand, price and department-specific details.",
   "Discover page, department pages and a Shop page.",
   "Favorites (saved listings), a collectibles Wishlist that alerts the member when a wanted card is listed or offered for trade, and Bookmarks for shows.",
   "Promoted listings appear in the feed but never push a real search result out of place (Chapter 8)."])
h2("3.5 Orders, cancellations, refunds and returns")
flow(["Order created", "Paid", "Label made / mailed", "In transit", "Delivered", "Earnings released"])
t(["Topic", "Rule", "Status"], [
 ["Unpaid orders", "A hold placed for an unpaid order is released if the order is deleted, fails, expires, or stays unpaid for 30 minutes.", "{ACTIVE}"],
 ["Cancelling", "The seller, the stream host, an admin or the owner can cancel. Buyers use “Request cancellation” or “Request refund / cancel” on the Orders page.", "{ACTIVE}"],
 ["Refunds", "A seller, admin or owner can refund a paid order. The buyer is told the money returns to their card in 5–10 business days.", "{ACTIVE}"],
 ["Ship-by deadline", "3 business days after payment, for every paid order — Marketplace and Live alike (Chapter 7.2).", "{ACTIVE}"],
 ["Late shipping", "If the seller has not shipped 72 hours after the ship-by date, the order is cancelled automatically and the buyer is told it was refunded. This review did not find the step that actually returns the money in that automatic job — staff must check and refund by hand (Chapter 19).", "{PARTIAL}"],
 ["Returns", "There is no returns process: no return requests, return labels or return tracking. Problems after delivery go through Disputes. A 3-day return-request policy for Marketplace and Live is being finalized by the owner; it is not a rule and must not be promised.", "{NOT IMPLEMENTED}"],
 ["Sales tax", "Calculated at checkout on items plus shipping from a table of US state rates and collected by the platform, not the seller. The app itself notes the table is a stopgap, not a full tax service.", "{PARTIAL}"],
], [18, 62, 20])

# ----------------------------------------------------------------------- 4
chapter(4, "Live Streaming")
p("Live is the livestream shopping and auction side of PullBid Live. An approved seller can showcase and sell any permitted merchandise on camera — the same range of goods as Marketplace — with real-time bidding and chat.")
h2("4.1 Creating and managing a show")
b(["Sellers schedule shows (Shows), edit them, and build a queue of items to sell. Queue items need 2–10 real photos, the same as listings. {ACTIVE}",
   "Followers and people who bookmarked the show get reminders; a reminder job runs every 10 minutes. {ACTIVE}",
   "Shows that go quiet are warned and then ended automatically. {ACTIVE}",
   "Any permitted item can be queued. The topic tags offered when setting up a show were collectibles-oriented when reviewed; whether show discovery covers all ten departments was not confirmed. {UNVERIFIED}"])
h2("4.2 Camera and streaming controls")
t(["Way to broadcast", "Use", "Status"], [
 ["Studio in the browser", "Go live from a phone or computer with camera and microphone selection.", "{ACTIVE}"],
 ["Phone as a second camera", "A one-time private link turns a phone into an extra camera angle. The link stops working when the show ends.", "{ACTIVE}"],
 ["OBS (broadcast software)", "For multi-camera productions, from the OBS Hub. Switching between OBS and the browser mid-show is intentionally disabled.", "{ACTIVE}"],
 ["Live captions", "Speech-to-text captions with an automatic fallback.", "{ACTIVE}"],
], [26, 58, 16])
p("Video runs on Cloudflare's live video services. A stream is shown as Live to viewers only once real video frames arrive.")
h2("4.3 Live auctions and purchases")
t(["Rule", "Detail", "Status"], [
 ["Item timer", "Each item has its own countdown (30 seconds unless the host sets another).", "{ACTIVE}"],
 ["Last-second bids", "A bid in the final 3 seconds adds 3 seconds. After 3 such extensions the item goes to sudden death.", "{ACTIVE}"],
 ["Host controls", "Start, next, sold, extend (+10 seconds) and end, by button or voice command.", "{ACTIVE}"],
 ["Instant-win price", "The host can set a price that lets a buyer win immediately. The app picks one winner and closes the round in a single step so two people can never both win.", "{ACTIVE}"],
 ["Pre-bids", "Buyers can place bids on queued items before they come up.", "{ACTIVE}"],
 ["Payment", "Wins are charged automatically to the buyer's saved payment method when the auction ends.", "{ACTIVE}"],
 ["Buyer platform fee", "2% of the items, capped at $5.00 per transaction, on the buyer's first 5 paid transactions in a stream. $0 from the 6th.", "{ACTIVE}"],
 ["Card processing", "Paid by the buyer on transactions 1–5 in a stream; absorbed by the seller from the 6th.", "{ACTIVE}"],
 ["Shipping deadline", "3 business days after payment, the same as Marketplace (Chapter 7.2).", "{ACTIVE}"],
 ["Flex rooms", "Social rooms. Auctions and instant-win are refused. Mature rooms sit behind an age gate. Private rooms need a fresh permission check to watch.", "{ACTIVE}"],
], [22, 62, 16])
h2("4.4 Viewer interaction")
b(["Chat with slow mode, tips and shoutouts, giveaways, item spotlight, break slots and a soundboard in Flex rooms.",
   "Notifications when followed sellers go live.",
   "Hosts and their moderators can mute, time out or ban a viewer from the stream."])
h2("4.5 Moderation and reporting")
b(["Viewers report a stream, user or message from the ⋯ menu. Reports land in Admin → Reports.",
   "Admins can end any live session from the Recovery tool. Ending a stream cuts the broadcast but keeps recordings and all sales records. {ACTIVE}",
   "The published agreements say streams may be AI-moderated and recorded. Real-time AI moderation of live video was not confirmed. {UNVERIFIED}"])

# ----------------------------------------------------------------------- 5
chapter(5, "PB Store / TCG NEGOTIATOR & PB Bazaar")
h2("5.1 The difference")
t(["", "PB Store / TCG NEGOTIATOR", "PB Bazaar", "Marketplace (for comparison)"], [
 ["What it sells", "Company-owned trading cards and TCG collectibles: Pokémon, Sports, One Piece, Yu-Gi-Oh!, Magic, Lorcana, sealed product, supplies, other card games.", "A broad range of consumer retail products supplied by CJ Dropshipping and a Shopify catalog.", "Anything a member lists in the ten departments."],
 ["Who posts products", "Owner and admins only.", "Admins import and approve supplier products.", "Approved member sellers."],
 ["Who ships", "The company.", "The supplier, after staff approval.", "The member seller."],
 ["Pricing", "Fixed price set by staff.", "Supplier cost plus markup with a profit floor.", "Seller's choice."],
 ["Buyer platform fee", "None.", "None.", "Marketplace none / Live 2%."],
 ["Seller commission", "None.", "None.", "5% / 8% weekly."],
 ["Local pickup", "No. Ships only.", "No. Partner shipping only.", "Yes, for verified sellers."],
 ["Today", "{NOT IN USE YET} 0 products", "{TEST ONLY} payments", "{ACTIVE}"],
], [17, 30, 28, 25])
h2("5.2 What is allowed in each division")
t(["Feature", "Marketplace", "PB Store / TCG NEGOTIATOR", "PB Bazaar"], [
 ["Buy Now", "Allowed", "Allowed", "Allowed"],
 ["Cart and checkout", "Allowed", "Allowed", "Allowed (own cart)"],
 ["Order history", "Allowed", "Allowed", "Allowed (own orders page)"],
 ["Offers", "Allowed", "Prohibited", "Prohibited"],
 ["Auctions and bids", "Allowed", "Prohibited", "Prohibited"],
 ["Trades", "Allowed", "Prohibited", "Prohibited"],
 ["Member-posted products", "Allowed", "Prohibited", "Prohibited"],
 ["Listing boosts", "Allowed", "Not used", "Not used"],
], [28, 20, 28, 24])
h2("5.3 PB Store / TCG NEGOTIATOR product management")
b(["Each product needs a name, description, category, condition, price, quantity, shipping price and 2–10 real photos.",
   "Products stay listed for 365 days.",
   "Product edits and deletions are kept in an audit trail.",
   "No products have been posted yet. {NOT IN USE YET}"])
h2("5.4 PB Bazaar product and store management")
b(["One store, PB Bazaar Direct, owned by the company. A store-application page exists for future partner stores; none are approved. {ACTIVE}",
   "Catalog scanning: a job runs every minute and works through the CJ catalog in small steps. Imported products stay hidden until each one is rechecked. {ACTIVE}",
   "Automatic approval: a product option is approved only with live stock, a confirmed US shipping quote and enough profit. A product is published when at least one option passes. Failures are recorded with a reason. {ACTIVE}",
   "Shopify products: synced every 3 hours; stock, prices and publish status follow the supplier. Pricing rule: 15% markup with at least $3.00 left after card fees, rounded up to the cent. {ACTIVE}",
   "Sold out or stale products are blocked from sale. Demo or unapproved supplier products cannot be published. {ACTIVE}",
   "Supplier costs and links are visible to admins only. Shoppers see only availability and delivery windows. {ACTIVE}",
   "Admin pages: Bazaar, Bazaar Suppliers (catalog, 4,955 published), Bazaar Shopify, Bazaar Orders."])
h2("5.5 PB Bazaar order workflow")
flow(["Shopper adds to Bazaar cart", "Checkout rechecks live cost, stock, shipping and tax", "Stock is held", "Test payment confirmed by Stripe", "Staff approve fulfillment", "Supplier ships"])
note("Bazaar is not taking real money", "Bazaar orders are test-payment, US-dollar only. Ordering from CJ is switched off and paying the supplier is manual only, so no supplier money is ever spent automatically. Shopify-sourced orders go to manual fulfillment. Launching Bazaar for real customers is a separate owner decision.", warn=True)

# ----------------------------------------------------------------------- 6
chapter(6, "Vault & Collections")
p("The Vault is the collector's tool inside PullBid Live. It serves the Trading Cards & Collectibles side of the platform; members who buy and sell other merchandise do not need it.")
h2("6.1 Adding and managing collectibles")
b(["Add a card by scanning it with the camera (AI identifies it) or by entering it. Real or catalog images are used. {ACTIVE}",
   "Optional AI-made images are Vault-only and labeled. {ACTIVE}",
   "Sold items are marked sold by the system only; a member cannot edit sale status. {ACTIVE}"])
h2("6.2 Collection organization")
b(["Collection Books: shows how complete each set is against the official set list.",
   "Missing Card Finder: lists cards a member still needs and where they are listed or offered for trade.",
   "Wishlist: alerts when a wanted item appears.",
   "Streaks, quests, daily crates, levels and achievements reward regular collecting. Rewards and experience points are only granted by the system after a verified event."])
h2("6.3 Valuations and integrations")
t(["Source", "Use", "Status"], [
 ["Card price catalog", "Synced daily; Vault values are refreshed every night.", "{ACTIVE}"],
 ["JustTCG price service", "A key is stored for price lookups.", "{ACTIVE}"],
 ["Grading certificate lookup", "A page exists to check PSA / BGS / CGC / SGC certificate numbers. The outside services it needs (PSA or GemRate) are not connected, so lookups report “unavailable”.", "{NOT CONFIGURED}"],
], [26, 54, 20])
p("A grading lookup never proves that a member owns a certificate and never changes Vault records.")
h2("6.4 Trading (PB Trade)")
b(["A Vault card set to “open for trade” and public becomes a trade post. There is no separate trade inventory.",
   "Smart Trade Discovery matches what a member wants against what others offer; two-way matches are shown first.",
   "Both sides must agree. Changes go through locked steps so neither side can alter a trade alone. {ACTIVE}",
   "Each sender pays for their own shipping label with their saved card. {ACTIVE}",
   "A trade stays locked while pending, accepted, shipped or delivered, or while a problem is unresolved.",
   "Admins oversee trades under Admin → PB Trade."])
h2("6.5 Privacy and visibility")
t(["Setting", "Who can see the Vault"], [
 ["Private (default)", "Only the owner."], ["Followers", "People who follow the member."],
 ["Friends", "The member's friends."], ["Public", "Everyone, except blocked users."]], [30, 70])
p("Per card, the owner can switch on: Accept trades, Trade plus cash, Accept offers, or Collection only (never for trade). A newer per-card privacy screen exists as a preview and does not save changes yet. {PREPARED – NOT ACTIVE}")

# ----------------------------------------------------------------------- 7
chapter(7, "Seller Hub")
h2("7.1 Seller tools")
t(["Tool", "What it does", "Status"], [
 ["Sell / Bulk sell", "Create one listing or many in any department; scan cards; choose shipping.", "{ACTIVE}"],
 ["My Listings", "Edit, boost and remove listings.", "{ACTIVE}"],
 ["Store dashboard", "Orders to pack, sales, commission this week, refunds, reviews.", "{ACTIVE}"],
 ["Shipping prep", "Scan, pack and prepare orders; buy labels.", "{ACTIVE}"],
 ["Shipping analytics", "On-time rate and shipping performance, refreshed nightly.", "{ACTIVE}"],
 ["Insights", "Sales reports.", "{ACTIVE}"],
 ["Insurance", "Seller's insurance claims.", "{ACTIVE}"],
 ["Payouts", "Balance, what is on hold and why, withdrawal requests, payout rules.", "{ACTIVE}"],
 ["Shows / Studio / OBS Hub", "Schedule and run live shows.", "{ACTIVE}"],
 ["Store design and QR code", "Branding for the storefront; the QR code download is for the store owner only.", "{ACTIVE}"],
], [26, 58, 16])
h2("7.2 Orders and fulfillment deadlines")
p("One deadline applies to every paid Marketplace and Live order. An hourly check runs these steps:")
t(["When", "What happens", "Status"], [
 ["Order is paid", "Ship-by date is set to 3 business days later.", "{ACTIVE}"],
 ["24 hours before ship-by", "Reminder to the seller. Further reminders follow a day apart once overdue (up to 3).", "{ACTIVE}"],
 ["24 hours late", "Order is marked late and a medium-level flag is added to the seller.", "{ACTIVE}"],
 ["72 hours late", "Order is cancelled automatically, a high-level flag is added to the seller, and the buyer is told the order was cancelled and refunded.", "{ACTIVE}"],
 ["Refund after automatic cancellation", "The automatic job changes the order and sends the notices. No step in it, and no stored rule behind it, was found that sends the money back to the buyer's card. Until this is fixed, an admin must refund these orders by hand.", "{PARTIAL}"],
 ["Tracking number", "The published agreement requires tracking within 24 hours of shipping.", "{PUBLISHED}"],
], [24, 58, 18])
p("A second hourly check, kept in the stored rules, also watches overdue orders: a daily reminder, a late mark 6 business days after payment, a payout hold and 14 days of reduced store visibility at 9 business days, and a staff audit entry at 14 business days. Because the 72-hour cancellation normally comes first, its later steps are rarely reached. Both checks were switched on at review time. {ACTIVE}")
note("Not changed, and not yet a rule", "The 3-business-day deadline and the reminder, late-flag and 72-hour cancellation steps are unchanged in Version 1.1. A proposed requirement for a carrier acceptance scan within 24–48 hours on Marketplace and Live orders is still being finalized by the owner. It is {NOT IMPLEMENTED} and must not be quoted to sellers.")
h2("7.3 Seller balances and payouts")
note("The payout rule, stated plainly", "A seller can withdraw 10% of each delivered order's earnings at first. That rises to 30% at 50 lifetime deliveries, 70% at 75 and 95% at 100. The remaining 5% is permanently reserved under the verified current implementation. Nothing is released by the passing of time. {ACTIVE}")
t(["Level", "Lifetime delivered orders", "Share the seller can withdraw", "Share still held"], [
 ["Starter", "0–49", "10%", "90%"],
 ["Bronze", "50–74", "30%", "70%"],
 ["Silver", "75–99", "70%", "30%"],
 ["Gold", "100 or more", "95%", "5% (reserved)"],
], [18, 28, 30, 24])
b(["When earnings release: 4 hours after the carrier confirms delivery, for tracked orders. {ACTIVE}",
   "How the held share is paid: there is no date on which it unlocks. When a seller reaches the next level, the higher percentage is applied to all of their delivered orders, and the difference becomes available. {ACTIVE}",
   "The final 5% is permanently reserved under the current implementation. It is not a time-based hold and does not unlock after 100 deliveries.",
   "A new seller's first 5 deliveries get extra screening. {ACTIVE}",
   "Envelope orders (trading cards under $20 mailed without tracking): the seller marks the order as mailed; earnings release when the buyer confirms receipt or 14 days after mailing with no problem reported, whichever comes first. No real order has used this yet. {ACTIVE}",
   "Earnings never release while a dispute, fraud review, chargeback, refund or staff hold is open. {ACTIVE}",
   "Admins can place or release a hold on an order, change a seller's release percentage (never above 95%), or freeze payouts. Every such action needs a written reason and is logged. {ACTIVE}",
   "Minimum withdrawal request: $1.00. Withdrawals are refused in the preview copy of the site. {ACTIVE}"])
t(["Example: one delivered order with $100.00 of seller earnings", "Available to withdraw", "Still held"], [
 ["Seller has 12 lifetime deliveries (Starter)", "$10.00", "$90.00"],
 ["The same seller later reaches 50 deliveries (Bronze)", "$30.00 in total", "$70.00"],
 ["Reaches 75 deliveries (Silver)", "$70.00 in total", "$30.00"],
 ["Reaches 100 deliveries (Gold)", "$95.00 in total", "$5.00 reserved"],
], [56, 24, 20])
h2("7.4 Seller performance and standing")
b(["Delivered-order count, fulfillment rate, cancellations and open disputes drive the Trusted Seller badge.",
   "Late and missed shipments add flags that staff see in Fraud & Security.",
   "Response-time badges show on the storefront.",
   "Admins can suspend (default 7 days) or ban an account under Suspensions."])

# ----------------------------------------------------------------------- 8
chapter(8, "Fees, Commissions & Financial Rules")
note("Scope", "These rules apply to Marketplace and Live only, in every department. PB Store / TCG NEGOTIATOR and PB Bazaar never use them. No staff member, including the owner, is exempt from fees when buying or selling.")
h2("8.1 Master fee table")
t(["Fee", "Paid by", "Amount", "Rule", "Status"], [
 ["Marketplace platform fee", "Buyer", "$0.00", "None. Buyers pay no Marketplace platform fee at any order size, accepted offers included (removed December 7, 2026).", "{ACTIVE}"],
 ["Live platform fee", "Buyer", "2%, max $5.00", "Per transaction, on the buyer's first 5 paid transactions in a stream. $0 after that. One payment equals one transaction, even if it covers several items.", "{ACTIVE}"],
 ["Card processing (Marketplace)", "Buyer", "Processor's rate", "Added so the charge covers items, shipping, tax and insurance. Published as about 2.9% + $0.30.", "{ACTIVE}"],
 ["Card processing (Live)", "Buyer, then seller", "Processor's rate", "Buyer-paid on transactions 1–5 in a stream; absorbed by the seller from the 6th.", "{ACTIVE}"],
 ["Seller commission", "Seller", "5% / 8%", "5% on the first $500 of sales in a week; 8% on everything above. Week runs from Monday 12:00 am Eastern.", "{ACTIVE}"],
 ["VIP credit", "Seller receives", "Back to 5%", "A week with $6,500 or more in delivered sales earns a credit that brings that whole week down to 5%, after staff review.", "{ACTIVE}"],
 ["Introductory offer", "Seller", "3%", "For 14 days, on up to $3,000 of sales, once per verified person or business. Only for sellers that staff enroll and activate in the Admin portal; nobody receives it automatically.", "{ACTIVE} – staff enrollment required"],
 ["Tips / shoutouts", "Host", "10%", "Buyer pays the tip amount; the platform keeps 10%.", "{ACTIVE}"],
 ["International", "Buyer", "4%", "When buyer or seller is outside the USA.", "{ACTIVE}"],
 ["Sales tax", "Buyer", "State rate", "Charged on items and shipping; collected by the platform; does not change the seller's earnings. Rates come from a simplified state table.", "{PARTIAL}"],
], [18, 11, 12, 43, 16])
p("Introductory offer: owner-approved and switched on November 30, 2026. Staff enroll, activate and pause a seller's offer in Fraud & Security → Promotions.")
h2("8.2 Commission examples")
t(["Sales in the week", "At 5% (first $500)", "At 8% (above $500)", "Commission charged", "VIP credit", "Final commission", "Overall rate"], [
 ["$300", "$15.00", "—", "$15.00", "—", "$15.00", "5.0%"],
 ["$500", "$25.00", "—", "$25.00", "—", "$25.00", "5.0%"],
 ["$1,000", "$25.00", "$40.00", "$65.00", "—", "$65.00", "6.5%"],
 ["$2,500", "$25.00", "$160.00", "$185.00", "—", "$185.00", "7.4%"],
 ["$6,499", "$25.00", "$479.92", "$504.92", "—", "$504.92", "7.8%"],
 ["$6,500", "$25.00", "$480.00", "$505.00", "$180.00", "$325.00", "5.0%"],
 ["$10,000", "$25.00", "$760.00", "$785.00", "$285.00", "$500.00", "5.0%"],
], [14, 14, 14, 15, 13, 15, 13])
h2("8.3 VIP seller qualification and approval")
n(["The seller's sales for one Monday-to-Sunday week reach $6,500.",
   "Only sales that are confirmed delivered count. Each week has a 14-day window for deliveries to be confirmed.",
   "The week appears in Admin → VIP Reviews for an admin or the owner to review. The credit is not automatic.",
   "The credit is the commission charged minus 5% of the week's sales. Credits are added as new entries; nothing is rewritten, and refunds do not reverse them automatically."])
h2("8.4 Buyer fee examples")
t(["Purchase", "Platform fee", "Why"], [
 ["Marketplace, $19.99 of items", "$0.00", "No Marketplace platform fee."],
 ["Marketplace, $20.00 of items", "$0.00", "No Marketplace platform fee."],
 ["Marketplace cart, 3 sellers, $85 of items", "$0.00", "No Marketplace platform fee."],
 ["Live, $40 win (1st transaction)", "$0.80", "2%."],
 ["Live, $300 win (2nd transaction)", "$5.00", "2% would be $6.00; capped at $5."],
 ["Live, any win (6th transaction in the same stream)", "$0.00", "Fee applies to the first 5 only."],
 ["PB Store or PB Bazaar, any amount", "$0.00", "These divisions have no buyer platform fee."],
], [46, 16, 38])
h2("8.5 Listing boosts")
t(["Package", "Price", "Length", "Rule"], [
 ["Free boost", "$0", "4 hours", "One every 7 days per seller."],
 ["Boost 1", "$2.00", "2 hours", ""], ["Boost 2", "$5.00", "4 hours", ""],
 ["Boost 3", "$10.00", "8 hours", ""], ["Boost 4", "$15.00", "12 hours", ""],
 ["Custom", "$1.25 per hour", "1–24 hours", "Setting exists in Admin → Listing Boosts."],
], [20, 20, 20, 40])
b(["At most 2 paid boosts per seller at a time; boosts do not renew.",
   "Promoted items take at most 10% of the feed (one promoted item after nine regular ones) and never remove a real search match.",
   "A paid boost switches on only after the payment is confirmed. Boosts are non-refundable once started. {PUBLISHED}",
   "Every seller can use the free weekly boost. Paid boosts are currently limited to staff accounts; other sellers are told paid boosts open when live payments are switched on. Opening them is an owner decision."])
h2("8.6 Insurance and signature")
b(["A package worth $100 or more must be insured for its value and ships with signature confirmation by default. The buyer may skip the signature only if the seller allows it. {ACTIVE}",
   "Buyers can add optional insurance in the cart. Active provider: Shippo Insurance at 1% of the covered value plus $0.50, covering loss and damage, up to $10,000. Four other providers are set up but switched off. {ACTIVE}",
   "Claims are reviewed in Admin → Insurance Claims (owner and admins only)."])
h2("8.7 Payouts, refunds and adjustments")
b(["Payout levels (10% / 30% / 70% / 95%, with 5% reserved) and holds: Chapter 7.3.",
   "Refunds go back to the original payment method. The published notice says non-recoverable processing fees may be deducted; how the app handles that amount was not confirmed. {UNVERIFIED}",
   "Seller withdrawal requests and changes to live payout accounts are refused in the preview copy of the site.",
   "Money checks run automatically: every 5 minutes, and two fuller checks every night. Problems appear as alerts on the owner's Finance page."])
note("Owner-only money view", "Total platform revenue, earnings and Stripe balances are visible to the owner only. Admins, moderators and support cannot open them.")

# ----------------------------------------------------------------------- 9
chapter(9, "Shipping & Fulfillment")
p("Shipping is priced by what the item really is. Most merchandise is charged the real package cost. Single trading cards have their own low-cost envelope rules, described separately in 9.2.")
h2("9.1 General merchandise (all departments)")
p("General goods in every department — and graded slabs, sealed product, bulk lots and accessories in the collectibles department — are charged the real package cost: a live carrier price when available, otherwise this estimate.")
t(["Package weight", "Estimate"], [
 ["Up to 4 oz", "$4.75"], ["4–16 oz", "$4.75 plus $0.35 per ounce over 4"], ["Over 16 oz", "$8.95 plus $0.30 per ounce over 16"]], [40, 60])
t(["Item type", "Assumed weight and size when the seller has not measured"], [
 ["General item", "16 oz · 10 × 8 × 4 in"], ["Accessory", "6 oz · 9 × 6 × 2 in"], ["Bulk lot", "16 oz · 8 × 6 × 4 in"],
 ["Sealed product", "24 oz · 10 × 7 × 4 in"], ["Graded card", "4 oz · 7 × 5 × 1 in"]], [40, 60])
b(["Sellers choose: buyer pays carrier rate, the app's recommended price, free shipping, or their own flat price.",
   "Everything one buyer gets from one seller ships together as one package where possible.",
   "The app can estimate a package's size and weight from the listing using AI; the seller decides the final price.",
   "Oversized items: the largest single package is 70 lb and 108 inches (length plus girth). Bigger shipments are split into several packages, each at carrier rate."])
h2("9.2 Trading card shipping (collectibles only)")
p("These rules apply only to single raw trading cards sold by members in the Trading Cards & Collectibles department, on Marketplace and in live shows. They do not apply to any other merchandise. PB Store / TCG NEGOTIATOR products carry their own shipping price set by staff.")
t(["Cards in top loaders", "Envelope weight", "Buyer pays", "Packaging"], [
 ["1–2", "up to 1 oz", "$0.80", "Envelope, no tracking"],
 ["3–4", "up to 2 oz", "$1.09", "Envelope, no tracking"],
 ["5–7", "up to 3 oz", "$1.38", "Envelope, no tracking"],
 ["8", "up to 3.5 oz", "$1.67", "Envelope, no tracking"],
 ["9 or more", "over 3.5 oz", "Carrier rate (from about $4.75)", "Tracked bubble mailer"],
 ["Any number, order worth $20+", "—", "Carrier rate (from about $4.75)", "Tracked bubble mailer — always"],
], [28, 18, 28, 26])
p("Envelope pricing is $0.80 for the first ounce plus $0.29 for each extra ounce. The app assumes 0.2 oz for the envelope plus 0.4 oz per top-loaded card. A title like “Charizard in top loader” is treated as a card; “25 top loaders” is treated as a supply. {ACTIVE}")
t(["Seller's choice for a card listing", "What it means"], [
 ["Standard", "Envelope from $0.80, as above."],
 ["Tracked", "Always a tracked bubble mailer, even under $20."],
 ["Free shipping", "The buyer pays nothing for shipping; the seller pays the postage. The seller is warned of this when choosing it."]], [36, 64])
h2("9.3 Labels, tracking and delivery")
b(["Labels are bought through Shippo from the seller's shipping screens. {ACTIVE}",
   "Carrier tracking updates arrive automatically and move the order to delivered. {ACTIVE}",
   "A label can be refunded only before the carrier's first scan. {ACTIVE}",
   "Admin → Shipping Health shows late and stuck shipments (owner and admins only)."])
h2("9.4 Buyer delivery upgrades")
p("Buyers can choose a faster or tracked service at checkout and pay the difference; they can upgrade but never downgrade the seller's choice. This works with test payments and test carrier prices only and is not yet available on real orders. {TEST ONLY}")
h2("9.5 Shipping adjustments and undercharges")
t(["Rule", "Status"], [
 ["If a label costs more than the buyer paid, the seller covers the difference. The platform never does.", "{ACTIVE} as a rule"],
 ["Automatic deduction of that difference from the seller's earnings on the order.", "{PREPARED – NOT ACTIVE}"],
 ["Shipping-debt record: if the seller was already paid, the amount owed is recovered from future earnings, in parts if needed, never from reserved or disputed money, never by reversing a completed transfer or charging a bank account.", "{PREPARED – NOT ACTIVE}"],
 ["Seller notice explaining this recovery policy on the Payouts screen.", "{ACTIVE}"],
 ["Crediting the buyer's $0.80 to a seller who uses their own stamp on a card envelope.", "{PREPARED – NOT ACTIVE}"],
], [72, 28], first_bold=False)
h2("9.6 Local pickup, freight and international")
b(["Local pickup: Marketplace only, for verified sellers in good standing. The seller gives a city or ZIP code, never a street address. Handoff is confirmed with a 6-digit code and buyers see a safety warning. Payment still happens through checkout. {ACTIVE}",
   "Freight (pallets, truck shipping): {NOT IMPLEMENTED}",
   "International: buyers are warned, pay the 4% fee and are responsible for customs. Sellers can block countries. Delivery times are not guaranteed. {ACTIVE}",
   "Live and Marketplace orders from the same seller are not combined into one shipment yet. {NOT IMPLEMENTED}",
   "Checkout charges the size-based estimate rather than a fresh carrier quote on real orders."])

# ----------------------------------------------------------------------- 10
chapter(10, "Buyer & Seller Protection")
note("Important", "No dispute has ever been filed on the platform and no appeal has ever been made. The process below is built, but it has not yet handled a real case. The first few disputes should be handled by an admin, with the owner kept informed but not deciding (see 10.4 for why).", warn=True)
p("These protections are the same for every Marketplace department and every live show. They do not depend on what is being sold.")
h2("10.1 Opening a dispute")
b(["Members open a dispute from the Disputes page, pick a reason and describe the problem (at least 10 characters). An order can be attached.",
   "Reasons: item not received, item not as described, counterfeit / fake, fraud / scam, other.",
   "Time limits {PUBLISHED}: within 7 days of delivery, or within 30 days of purchase if the item never arrived.",
   "These limits are a stated policy. The app does not reject a late dispute by itself; staff check the dates and apply the policy by hand. Automatic rejection: {NOT IMPLEMENTED}"])
h2("10.2 Stages")
flow(["Opened", "Evidence pending", "Under review", "Escalated (if needed)", "Decision", "Closed"])
t(["Decision stage in the app", "Meaning"], [
 ["Resolved – refund", "Buyer is refunded."],
 ["Resolved – rebook", "Stage exists in the app; its exact handling was not confirmed. {UNVERIFIED}"],
 ["Resolved – partial", "Part refund."], ["Rejected", "The claim is not upheld."], ["Closed", "Final closure for both sides."]], [36, 64])
p("The first decision is recorded as one of: buyer favored, seller favored, split, dismissed, or no-fault refund.")
h2("10.3 Evidence and responsibilities")
b(["Both sides add messages and photos to the dispute thread. Staff review uploads in Admin → Evidence.",
   "Buyers: photos of the item and packaging, and tracking details. The published notice says disputes without evidence will be denied.",
   "Sellers: proof of shipment, listing photos, tracking. The published agreement says sellers must respond “promptly”. A fixed number of hours or days for the seller's reply is not defined. {NOT IMPLEMENTED}",
   "Staff-only notes, payment checks and investigation findings are never shown to the buyer or seller.",
   "A “payment check” button compares the dispute with the payment record before money is moved."])
h2("10.4 Appeals")
h3("Dispute appeals — the complete policy")
p("For each dispute, the buyer and the seller may each appeal up to three times, through three review levels taken in order.")
t(["Appeal", "Who reviews it", "Who may not review it"], [
 ["Appeal 1", "An administrator who did not make the original decision.", "The person who made the original decision; the buyer; the seller; the owner (reserved for Appeal 3)."],
 ["Appeal 2", "A different administrator who handled neither the original decision nor Appeal 1.", "Anyone who made the original decision or reviewed an earlier appeal on this dispute; the owner."],
 ["Appeal 3", "The platform owner. This is the final review.", "Anyone other than the owner."],
], [14, 42, 44])
b(["The same administrator must never handle two consecutive review levels. In the stored rules this is stricter still: nobody who decided the dispute, or reviewed any earlier appeal on it, can review a later one.",
   "The third appeal is the final decision. There is no fourth appeal.",
   "Each side has its own count: the buyer has up to three appeals and the seller has up to three appeals on the same dispute.",
   "An appeal can be made only after the first decision is recorded, and not on a dispute that is already closed or dismissed.",
   "One at a time: a side must receive the decision on its current appeal before making the next.",
   "The appeal must give reasons (at least 30 characters) and may include evidence.",
   "A side may give up its remaining appeals in writing.",
   "Reviewers for Appeals 1 and 2 must hold the administrator role. Moderators cannot review dispute appeals.",
   "An appeal decision is recorded as upheld, overturned, modified or sent back for a new look, with an explanation both sides can read. Every assignment and decision is kept in a permanent record."])
t(["Part of the appeal process", "Status"], [
 ["The rules above (three appeals per side, reviewer independence, owner-only third level, permanent records), stored in the platform's database.", "{ACTIVE}"],
 ["A screen for a buyer or seller to file a dispute appeal.", "{NOT IMPLEMENTED}"],
 ["A screen for staff to assign a reviewer and record an appeal decision.", "{NOT IMPLEMENTED}"],
 ["A time limit for filing an appeal after a decision.", "{NOT IMPLEMENTED} — no limit is defined"],
 ["Published wording on the legal pages.", "{PUBLISHED} in the working copy; live at the next publish"],
], [70, 30], first_bold=False)
note("Three practical limits staff must know", "1) No screen exists yet, so today an appeal is requested through Support and cannot be recorded in the appeal records until screens are built. 2) The owner can review only one Appeal 3 per dispute: if both the buyer and the seller reach Appeal 3 on the same dispute, the stored rule blocks the owner from the second one. 3) If the owner makes the first decision on a dispute, the owner cannot later review its appeal — so the owner should not decide disputes at the first stage. With three administrators today, one dispute in which both sides appeal twice would need four different administrators for the appeals, besides whoever made the first decision. These points need an owner decision (Chapter 19).", warn=True)
h3("Account-limit appeals")
b(["Members appeal an account limit from the Appeals page. A person reviews every appeal; nothing is decided automatically. One open appeal per limit. {ACTIVE}",
   "This is separate from dispute appeals and has a single review."])
h2("10.5 Strikes and enforcement")
t(["Tool", "What exists", "Status"], [
 ["Numbered strike policy (for example 3 strikes)", "No such system exists in the app or in the published policies. A seller notice calls an automatic cancellation a “late strike”, but strikes are not counted toward any penalty.", "{NOT IMPLEMENTED}"],
 ["Seller late-shipping flags", "Automatic flags at 24 hours late and at 72 hours late (with auto-cancel).", "{ACTIVE}"],
 ["Unpaid buyers", "Unpaid wins are counted. The help page says repeated misses may pause bidding for 30 days. Staff apply, extend or clear buying limits in Admin → Buyer Risk. Automatic pausing was not confirmed.", "{PARTIAL}"],
 ["Suspension / ban", "Admins set a suspension (default 7 days) or a ban with a reason.", "{ACTIVE}"],
 ["Payout hold or freeze", "Admins and owner, with a reason, logged.", "{ACTIVE}"],
], [26, 54, 20])
note("Safeguards the team must follow", "Never ban on a network address alone. A person must review before any permanent ban. Detection rules stay confidential. Risk checks never change fees or payouts by themselves. The reporter's identity is kept private from the person reported.")
h2("10.6 Fraud prevention")
b(["Off-platform payment wording is blocked or warned in messages, listings and offers (Chapter 12).",
   "A fraud sweep runs every 6 hours and feeds Admin → Fraud & Security.",
   "Chargebacks filed instead of a dispute are treated as payment abuse. {PUBLISHED}"])

# ----------------------------------------------------------------------- 11
chapter(11, "Community & Social Features")
t(["Feature", "What members can do", "Status"], [
 ["Feed and posts", "Post text and photos; edit history is kept; deleted posts are kept privately for staff review and cannot be restored publicly by admins (owner only).", "{ACTIVE}"],
 ["Comments and replies", "On posts and community posts.", "{ACTIVE}"],
 ["Reactions and likes", "On posts, community posts and Arena posts.", "{ACTIVE}"],
 ["Stories", "Disappear after 24 hours; highlights can stay on the profile; an archive is kept. New stories pass an image check before they appear.", "{ACTIVE}"],
 ["Show-off", "A page for showing finds and collections.", "{ACTIVE}"],
 ["Following", "Follow members and sellers; get notified when they go live.", "{ACTIVE}"],
 ["Messages", "Direct messages, with message requests from people you do not follow.", "{ACTIVE}"],
 ["Communities", "Twelve hubs today, all collector-themed: Pokémon, One Piece, Magic, Yu-Gi-Oh!, Dragon Ball, Lorcana, Digimon, Sports, Funko, Manga, Memorabilia, Other. No hubs exist yet for the other departments.", "{ACTIVE}"],
 ["Arena", "A companion battle game unlocked by Vault cards, with ranks Rookie, Veteran, Elite, Champion, Legend and per-category leaderboards. Results are decided by the system, not the player's device.", "{ACTIVE}"],
 ["Quests, rewards, crates, collection wheel", "Daily activities with cosmetic rewards.", "{ACTIVE}"],
 ["Tutorials and guided tours", "Videos and walkthroughs with three guide characters (Hoshi, Vexa, Krome).", "{ACTIVE}"],
 ["Help chat", "An AI help assistant plus the Support ticket page.", "{ACTIVE}"],
], [24, 60, 16])
h2("11.1 Notifications")
p("Members choose which notifications they get under Settings → Notifications: Live shows, Bids and auctions, Orders and shipping, Social, Seller activity, System and support. Notifications arrive in the app, by push on web and mobile, and by email for receipts, the welcome message and a daily orders digest.")
h2("11.2 Reporting and moderation")
b(["Report from the ⋯ menu on a profile, post, message, listing, order or stream.",
   "Reports are sorted in Admin → Reports by type: Chat / Messages, Orders, Users, Streams, Posts, Listings.",
   "Blocking works both ways: blocked users cannot see each other's content or reply to stories.",
   "Reports about a staff member's conduct go to a separate queue."])

# ----------------------------------------------------------------------- 12
chapter(12, "Security, Fraud Prevention & International Access")
h2("12.1 Account risk levels")
t(["Level", "Score", "What the app may do by itself"], [
 ["Low", "0–29", "Nothing."], ["Medium", "30–69", "Ask for an extra verification step."],
 ["High", "70–89", "Hold money actions until reviewed."], ["Critical", "90–100", "Temporary hold and staff review."]], [20, 20, 60])
b(["The app never bans anyone automatically. The strongest automatic step is a temporary hold for review. {ACTIVE}",
   "Risk signals fade: they count half as much every 45 days and are ignored after a year. Good history (verification, delivered orders, account age) lowers the score.",
   "Risk scores are for staff only and are never shown to members."])
h2("12.2 Device and duplicate-account detection")
b(["Each sign-in stores an app-made device ID, approximate country and scrambled network details. {ACTIVE}",
   "Possible linked accounts are sent to a staff review list; staff decide. {ACTIVE}",
   "The Identity Audit tool lets admins search by fingerprint, acting user and time."])
h2("12.3 Promotion abuse prevention")
p("To keep the introductory 3% seller offer to one per person or business, the app stores scrambled fingerprints of the verified phone, confirmed email and payout account. These cannot be turned back into the original details. The offer is active, but a seller receives it only after staff enroll and activate them in Fraud & Security → Promotions. {ACTIVE}")
h2("12.4 International sign-in")
p("The country of each sign-in is recorded and the distance between sign-ins is measured so that unlikely travel raises the risk level. No country is blocked from signing in by this feature. The exact thresholds were not reviewed. {PARTIAL}")
h2("12.5 Two-step sign-in and staff security")
b(["Staff must pass two-step sign-in (authenticator app) to open admin tools. {ACTIVE}",
   "Every time staff open private member information it is written to the Private Access Log, which only the owner can read. {ACTIVE}",
   "Staff actions (holds, role changes, bans, overrides) are written to audit logs. {ACTIVE}"])
h2("12.6 Keeping payments on the platform")
p("Messages, listings and offers are checked for payment handles, links and requests to skip checkout. High-risk text is blocked with this message: “For buyer and seller protection, payments must stay on PullBid Live.” Medium-risk text shows a warning and asks the sender to confirm. Local pickup is fine when paid through checkout. {ACTIVE}")
h2("12.7 Privacy and sensitive data")
b(["ID documents and card numbers are handled by Stripe and are not stored by PullBid Live.",
   "Private photos, story media and claim evidence are checked for permission on every view; there are no reusable private links.",
   "Seller addresses are never sent to buyers; carriers receive only the origin area for a price quote.",
   "Full vehicle VINs are not stored publicly.",
   "This handbook contains no passwords, keys or detection thresholds, and staff must not write them down anywhere. {PROPOSED}"])

# ----------------------------------------------------------------------- 13
chapter(13, "Administration & Team Management")
h2("13.1 Staff workspaces")
t(["Role", "Workspace name", "Opens by default", "Staffed today"], [
 ["Owner", "Owner Portal", "Reports", "Yes (1)"], ["Admin", "Admin Portal", "Reports", "Yes (3)"],
 ["Moderator", "Moderator Workspace", "Reports", "No"], ["Support", "Support Desk", "Support", "No"]], [20, 32, 26, 22])
p("There is also a Control Center overview with sections for Members, Administrators, Live Control, Reports & Disputes, Stores, Finance, Notifications, System Settings and Audit Logs. It runs in the preview copy and links to the tools below. Staff sign in through a separate administration sign-in page.")
h2("13.2 Admin tools and who can open them")
Y, N = "✓", "—"
t(["Tool", "Purpose", "Owner", "Admin", "Mod", "Support"], [
 ["Reports", "Member reports by type", Y, Y, Y, N],
 ["Support", "Ticket inbox and replies", Y, Y, Y, Y],
 ["Order Lookup", "Find an order and its status", Y, Y, Y, Y],
 ["Verifications", "Approve, deny or re-verify sellers", Y, Y, Y, N],
 ["Mod: Reports", "Moderation queue incl. staff-conduct reports", Y, Y, Y, N],
 ["Orders", "All orders and problem orders", Y, Y, N, N],
 ["Disputes / Mod: Disputes", "Move disputes through stages; payment check", Y, Y, N, N],
 ["Evidence", "Review uploaded evidence", Y, Y, N, N],
 ["Users / Mod: Users", "Search members; member file", Y, Y, N, N],
 ["Name changes", "History of username changes", Y, Y, N, N],
 ["Suspensions", "Suspend or ban with a reason", Y, Y, N, N],
 ["Roles", "Give or remove staff roles", Y, Y, N, N],
 ["Seller Badges", "Trusted Seller review and notes", Y, Y, N, N],
 ["VIP Reviews", "Weekly VIP credit review", Y, Y, N, N],
 ["Fraud & Security", "Risk list, review queues, promotions, payout holds", Y, Y, N, N],
 ["Buyer Risk", "Unpaid buyers and buying limits", Y, Y, N, N],
 ["Audit Log / Mod: Audit", "Record of staff actions", Y, Y, N, N],
 ["Mod: Content", "Deleted posts and stories kept for review", Y, Y, N, N],
 ["Tutorials", "Manage tutorial videos", Y, Y, N, N],
 ["Beta Invites", "Invites and access requests", Y, Y, N, N],
 ["Shipping Health, Insurance Claims", "Late shipments; claim decisions", Y, Y, N, N],
 ["PB Trade, Listing Boosts, Push, Collection Wheel, Identity Audit, Bazaar, Vehicles, Performance, Recovery", "Division and system tools", Y, Y, N, N],
 ["Revenue and Finance", "Platform income, balances, platform payouts", Y, N, N, N],
 ["Private Access Log", "Who opened private member data", Y, N, N, N],
], [28, 36, 9, 9, 8, 10])
p("No admin tool exists yet for assigning or deciding dispute appeals (Chapter 10.4).")
h2("13.3 Escalation")
flow(["Support", "Moderator", "Admin", "Owner"])
p("Until moderator and support accounts are created, admins handle the first two steps. Anything involving money leaving the platform, a permanent ban, a threat to someone's safety, a legal request or a suspected data leak goes to the owner the same day. {PROPOSED}")

# ----------------------------------------------------------------------- 14
chapter(14, "Platform Settings & Integrations")
h2("14.1 Settings staff can change")
t(["Setting", "Where", "Who", "What changing it does"], [
 ["Listing boost packages, free boost length and frequency, feed share (1–10%), paid boosts per seller (1–5)", "Admin → Listing Boosts", "Owner, Admin", "Changes prices and limits for all sellers immediately."],
 ["Staff roles", "Admin → Roles", "Owner, Admin", "Gives or removes access to staff tools."],
 ["Seller verification status", "Admin → Verifications", "Owner, Admin, Mod", "Unlocks or locks selling and going live."],
 ["Seller release percentage / freeze", "Fraud & Security → Payout holds", "Owner, Admin", "Changes how much of a seller's earnings release (never above 95%); logged with a reason."],
 ["Buying limits", "Admin → Buyer Risk", "Owner, Admin", "Pauses or restores a member's bidding and buying."],
 ["Suspensions and bans", "Admin → Suspensions", "Owner, Admin", "Locks an account for a set time or permanently."],
 ["Introductory offer enrollment", "Fraud & Security → Promotions", "Owner, Admin", "Starts, pauses or ends a seller's 3% period. Without enrollment a seller pays the normal 5% / 8%."],
 ["Bazaar store status, pricing rules, product publish / hide", "Admin → Bazaar pages", "Owner, Admin", "Controls what shoppers see in PB Bazaar. Bulk actions are limited to hidden drafts."],
 ["Collection wheel prizes", "Admin → Collection Wheel", "Owner, Admin", "Changes reward slots."],
 ["Tutorials", "Admin → Tutorials", "Owner, Admin", "Adds or removes help videos."],
 ["Beta invites", "Admin → Beta Invites", "Owner, Admin", "Lets invited people in."],
 ["Insurance providers on/off and rates", "Stored setting, no admin screen found", "—", "{UNVERIFIED} how staff change it"],
 ["Fee, commission and payout-level amounts", "Built into the app", "—", "Cannot be changed from a screen; needs an owner-approved app change."],
], [30, 24, 16, 30])
p("Member settings are listed in Chapter 2.3.")
h2("14.2 Connected services")
t(["Service", "Used for", "Status"], [
 ["Lovable Cloud", "Database, sign-in, file storage, live updates. One shared copy serves both the preview and the public site.", "{ACTIVE}"],
 ["Stripe", "Card payments, seller identity checks, seller payouts. Both a test account and a live account are set up. The public site is set to the live account; the preview uses the test account. Not changed in this review.", "{ACTIVE} – see Chapter 19"],
 ["Shippo", "Shipping prices, labels, tracking updates, insurance.", "{ACTIVE}"],
 ["Cloudflare (live video)", "Live streams and playback.", "{ACTIVE}"],
 ["Cloudflare Turnstile", "Bot checks.", "{ACTIVE}"],
 ["Lovable AI", "Item and card identification, package size estimates, help chat, listing screening, story image checks, daily hype post, Arena.", "{ACTIVE}"],
 ["ElevenLabs", "Voice for tutorials and live captions.", "{ACTIVE}"],
 ["Email (Lovable email / Resend)", "Welcome email, order receipt, daily orders digest, sign-in emails.", "{ACTIVE}"],
 ["Push notifications", "Web push and Android push are configured. iPhone push setup was not confirmed.", "{PARTIAL}"],
 ["Google and Apple sign-in", "Social sign-in on web and in the mobile app.", "{ACTIVE}"],
 ["Mobile app shell", "iPhone and Android app wrappers exist in the project. App-store release status was not confirmed.", "{UNVERIFIED}"],
 ["CJ Dropshipping", "Bazaar catalog, stock, shipping quotes. Ordering switch is off.", "{PARTIAL}"],
 ["Shopify catalog", "Bazaar products and live shipping rates.", "{ACTIVE}"],
 ["JustTCG and card catalog sync", "Card prices and set lists for the collectibles side.", "{ACTIVE}"],
 ["PSA / GemRate", "Grading certificate checks.", "{NOT CONFIGURED}"],
 ["Tax service (Stripe Tax)", "Used in Bazaar checkout. Marketplace and Live use the state-rate table.", "{PARTIAL}"],
], [24, 56, 20])
h2("14.3 Automatic jobs")
t(["Job", "How often"], [
 ["Finish stuck auctions; clear stale viewer counts; Bazaar CJ catalog scan", "Every minute"],
 ["End inactive streams; clear stale co-host video", "Every 2 minutes"],
 ["Expire offers; auction-ending alerts; platform money check", "Every 5 minutes"],
 ["Show reminders", "Every 10 minutes"],
 ["Shipping reminders and 72-hour cancellation; second late-shipment check", "Every hour"],
 ["Bazaar Shopify sync", "Every 3 hours"],
 ["Fraud sweep", "Every 6 hours"],
 ["Vault revaluation; card catalog sync; financial check; Stripe check; shipping analytics; old-notification cleanup; Trusted Seller re-check; daily hype post", "Once a day"],
], [74, 26], first_bold=False)
p("All 21 jobs were switched on when rechecked for Version 1.1. A public Status page shows the health of live auctions, Marketplace, checkout, seller payouts and live updates.")

# ----------------------------------------------------------------------- 15
chapter(15, "Rules, Policies & Regulations")
h2("15.1 Published policies")
p("Four pages were corrected on December 1, 2026 to match what the app does. The corrected wording is in the working copy of the site and reaches customers at the next publish, which only the owner authorizes.")
t(["Document", "Last updated", "Key points"], [
 ["Terms of Service", "May 4, 2026", "18+. One account per person. No fraud, fakes, harassment, auction manipulation or off-site deals. Bids are binding. The platform connects buyers and sellers and is not a party to the sale. Accounts may be warned, suspended or banned. Contact: support@pullbidlive.com."],
 ["Buyer Terms", "Dec 7, 2026 (updated)", "Bids and instant wins are final. Pay within the cart window. No Marketplace platform fee; Live 2% fee capped at $5 on the first 5 transactions; sales tax collected at checkout; 4% international fee. No false chargebacks; use the dispute system first. Dispute time limits and the three-level appeal policy."],
 ["Seller Agreement", "Dec 1, 2026 (corrected)", "Ship within 3 business days, live wins included; late flag at 24 hours and cancellation at 72 hours; tracking within 24 hours; 2–10 real photos, no AI images; no counterfeits; commission 5% / 8% weekly; payout levels 10 / 30 / 70 / 95% with 5% reserved; release timing; three-level appeal policy; the platform collects sales tax."],
 ["Seller & Live Host Agreement", "Dec 1, 2026 (corrected)", "Verification and admin approval before selling or going live; 3-business-day shipping; Live buyer fees and seller-absorbed processing from the 6th transaction; commission; payout levels; three-level appeal policy; prohibited items; no shill bidding; streams may be AI-moderated and recorded."],
 ["Community Guidelines", "May 6, 2026", "Be respectful, be honest, keep it legal and safe; no nudity, hate, threats, scams, weapons, drugs; report in the app; severe violations mean immediate permanent ban."],
 ["Important Notice", "Dec 1, 2026 (corrected)", "International customs and 4% fee; Marketplace and Live platform fees with their limits; who pays card processing; weekly commission; sales tax; 3-business-day shipping for all orders; dispute time limits; three-level appeal policy; refund terms; prohibited items; chargeback abuse; auction rules."],
 ["Privacy Policy", "On site", "What is collected and why; shared with Stripe and Cloudflare; data is not sold; rights to access, correct and delete. Contact: privacy@pullbidlive.com."],
 ["Account Deletion", "On site", "How to delete an account and what is kept."],
], [20, 18, 62])
h2("15.2 Prohibited items and activities {PUBLISHED}")
b(["Counterfeit, replica, reprinted, proxy or knowingly altered items sold as authentic.",
   "Stolen goods or items the seller has no right to sell.",
   "Adult content, weapons, drugs and regulated substances, recalled items, hate-symbol merchandise.",
   "Items that infringe trademarks or break US, EU or destination-country law.",
   "Shill bidding, fake bidders, collusion, misleading auctions, fake giveaways.",
   "Asking for or taking payment outside PullBid Live.",
   "Fake accounts, impersonation, bots.",
   "Harassment, hate speech, threats, doxxing, spam, stream raids.",
   "AI-made images on any listing or live-show item (app rule, enforced)."])
h2("15.3 Refund, dispute and shipping policy {PUBLISHED}")
b(["Disputes: within 7 days of delivery, or 30 days of purchase if never delivered, with photo and tracking evidence.",
   "Appeals: buyer and seller may each appeal a dispute decision up to three times — two different administrators, then the owner, whose decision is final (Chapter 10.4).",
   "Mystery breaks, slabs marked “as-is” and digital items are final sale unless misrepresented.",
   "Refunds return to the original payment method.",
   "Ship within 3 business days of payment, for Marketplace orders and live-show wins alike. The earlier 5-business-day wording for live wins was removed.",
   "Returns: no returns policy is published, because no returns process exists."])
h2("15.4 Internal procedures {INTERNAL}")
p("Owner-approved working rules already in force: owner-only revenue; human review before permanent bans; no network-address-only bans; reporter privacy; division separation; Stripe and supplier safeguards; approval required before payment, security, database or production changes.")
h2("15.5 Policies that do not exist yet {PROPOSED}")
b(["Returns policy. A 3-day return-request policy for Marketplace and Live is being finalized by the owner; who pays return shipping is undecided.",
   "Carrier acceptance scan within 24–48 hours for Marketplace and Live orders — being finalized by the owner.",
   "Seller response deadline in disputes.",
   "Time limit for filing a dispute appeal.",
   "Numbered strike or penalty ladder.",
   "PB Store / TCG NEGOTIATOR and PB Bazaar customer terms (shipping times, returns, cancellations).",
   "Listing boost terms.",
   "Local pickup safety terms.",
   "Published wording for shipping-shortfall recovery (only when it is switched on).",
   "Staff confidentiality and data-handling agreement."])

# ----------------------------------------------------------------------- 16
chapter(16, "Team Standard Operating Procedures")
note("Status of these procedures", "{PROPOSED} These step-by-step procedures were written for this handbook using only tools that exist in the app today. They become team rules once the owner adopts them. Until moderator and support accounts exist, admins carry out every step.")
def sop(title, who, steps):
    S.append(CondPageBreak(90)); S.append(_mark(Paragraph(esc(title), st_h2), 1, title))
    S.append(Paragraph("<b>Who:</b> " + esc(who), st_body)); n(steps)
sop("SOP 1 — Approving a seller", "Admin (Moderator once staffed)", [
 "Open Admin → Verifications. Pending requests show the member's name, request reason, seller status and number of reports against them.",
 "Open the member's file and check for reports, linked-account reviews and earlier denials.",
 "Confirm the member has completed the Stripe identity check; selling stays locked without it.",
 "Choose Approve, Deny (write the reason) or Re-verify required (write the reason).",
 "If unsure, or if the member has open reports, pass to the owner before approving."])
sop("SOP 2 — Reviewing a listing", "Admin (Moderator once staffed)", [
 "Open Admin → Reports → Listings, or the listing review queue in Fraud & Security.",
 "Check for 2–10 real photos of the actual item (front and back for trading cards). No AI-made images.",
 "Check the title, condition and description match the photos and the department, and that there is no request to pay or talk outside the platform.",
 "Check the item is not prohibited (Chapter 15.2). Vehicles: use Admin → Vehicles.",
 "If it breaks a rule, remove or restrict it, write the reason, and message the seller. Suspected counterfeits go to an admin with screenshots."])
sop("SOP 3 — Handling a customer complaint", "Support (Admin until staffed)", [
 "Open Admin → Support and read the whole ticket, its category and priority.",
 "Find the order in Order Lookup. Note payment status, shipping status and tracking.",
 "Reply in plain language within one business day: what you found, what happens next, and by when.",
 "If the buyer wants money back, explain how to open a dispute, or pass to an admin if the order qualifies for cancellation.",
 "Never promise a refund, a return, a ban or a payout. Only admins and the owner decide those, and there is no returns process."])
sop("SOP 4 — Investigating a suspicious account", "Admin", [
 "Open Admin → Fraud & Security and find the account in the risk list. Note the level and the reasons shown.",
 "Open the member's activity and, if needed, Identity Audit for linked sign-ins.",
 "Compare with orders, disputes and reports. One signal alone is never proof.",
 "Choose the lightest action that protects people: none, a payout hold on specific orders, a buying limit, or a temporary suspension. Write the reason every time.",
 "Never ban on a network address alone. A permanent ban needs a second person's review and the owner's agreement.",
 "Tell the member how to appeal from the Appeals page."])
sop("SOP 5 — Processing a dispute", "Admin. The owner is informed but does not decide, so the owner stays free for Appeal 3.", [
 "Open Admin → Disputes. Read the reason, description and attached order.",
 "Check the dates against the policy by hand: 7 days from delivery, or 30 days from purchase if never delivered. The app does not do this for you.",
 "Move the dispute to Evidence pending and ask both sides for photos and tracking in the dispute thread.",
 "Review uploads in Admin → Evidence. Check carrier tracking and the listing photos.",
 "Move to Under review. Run the payment check before any money decision.",
 "Record the decision: buyer favored, seller favored, split, dismissed or no-fault refund, with a clear note both sides can read. Note your own name in the record — you may not review any appeal on this dispute.",
 "Tell both sides they may appeal (Chapter 10.4).",
 "Close the dispute only after the refund or release is confirmed and appeals are finished or given up."])
sop("SOP 6 — Reviewing an account-limit appeal", "Admin who did not make the original decision", [
 "Open the appeal queue in Fraud & Security. Read the member's message and the original reason.",
 "Check the facts again from the beginning, as if new.",
 "Decide: lift, shorten or keep the limit. Write the reason in words the member will understand.",
 "If you made the original decision, hand the appeal to another admin or the owner."])
sop("SOP 7 — Handling a refund", "Admin or owner", [
 "Confirm the order is paid and find out whether it has shipped.",
 "Not shipped: cancel the order with a reason; the refund is issued with the cancellation.",
 "Cancelled automatically for late shipping: open the order and confirm the money actually went back to the buyer. If it did not, refund it by hand and tell the owner.",
 "Shipped or delivered: use the dispute process unless the seller agrees to refund.",
 "Tell the buyer the money returns to their card in 5–10 business days.",
 "Check the order shows as refunded and that the seller's earnings for it are no longer releasing."])
sop("SOP 8 — Managing a shipping problem", "Admin", [
 "Open Admin → Shipping Health for late or stuck shipments.",
 "Not shipped and late: message the seller. The app cancels automatically 72 hours after the ship-by date; then follow SOP 7, step 3.",
 "Tracked and stuck: check the carrier status; if insured, help the buyer or seller file a claim (Admin → Insurance Claims).",
 "Card envelope without tracking: remind the buyer to confirm receipt; earnings release after 14 days if no problem is reported.",
 "Label cost more than the buyer paid: the seller covers it. Automatic deduction is not switched on, so record the amount and tell the owner."])
sop("SOP 9 — Escalating a serious incident", "Anyone on the team", [
 "Serious means: a threat to someone's safety, content involving minors, suspected stolen or counterfeit goods at scale, a suspected data leak, a payment problem affecting several people, or a legal or police request.",
 "If it is happening on a live stream, an admin ends the stream from Admin → Recovery.",
 "Save the evidence: links, screenshots, usernames, order numbers. Do not delete anything.",
 "Tell the owner straight away by phone or direct message, then write a short summary.",
 "Do not reply to press, lawyers or police yourself. The owner answers."])
sop("SOP 10 — Replying to buyers and sellers", "Everyone", [
 "Use the member's name and plain words. No blame, no sarcasm.",
 "Say what you checked, what you found and what happens next.",
 "Quote the rule from the published pages when you enforce one.",
 "Never share another member's private details, a reporter's identity, or how fraud is detected.",
 "Never ask for a password, card number or two-step code.",
 "If you do not know, say so and give a time when you will come back with an answer."])
sop("SOP 11 — Reviewing a dispute appeal", "Appeal 1 and 2: an administrator. Appeal 3: the owner only.", [
 "Confirm the appeal is allowed: a first decision exists, the dispute is not closed, the side appealing has used fewer than three appeals, and its previous appeal has been decided.",
 "Choose the reviewer. Appeal 1: an administrator who did not make the original decision. Appeal 2: a different administrator who handled neither the original decision nor Appeal 1. Appeal 3: the owner.",
 "Check independence before starting: the reviewer is not the buyer or seller, did not make the first decision, and has not reviewed any earlier appeal on this dispute — from either side.",
 "Review everything from the beginning, including new evidence. Do not rely on the earlier reviewer's reasoning.",
 "Decide: upheld, overturned, modified, or sent back for a new look. Write an explanation both sides can read. Keep staff-only notes separate.",
 "Run the payment check before any money moves as a result of the decision.",
 "After Appeal 3, tell both sides the decision is final.",
 "Until appeal screens exist, keep a dated written record of who reviewed each level and what was decided, and tell the owner. Never let the same administrator review two levels."])

# ----------------------------------------------------------------------- 17
chapter(17, "Troubleshooting & Frequently Asked Questions")
t(["Problem", "How to recognise it", "Correct response"], [
 ["“Is PullBid Live only for trading cards?”", "—", "No. It is a multi-category marketplace with ten departments and live shows. Cards are one department, plus the PB Store / TCG NEGOTIATOR division."],
 ["“I can't bid or check out.”", "Member has not accepted the current agreements, has no saved payment method, or has a buying limit.", "Ask them to accept the agreements and add a payment method. Check Buyer Risk for a limit; if there is one, point them to Appeals."],
 ["“I can't sell or go live.”", "The Stripe identity check is unfinished, the Seller Agreement is not accepted, or verification is pending.", "Tell them which step is open. Check Admin → Verifications."],
 ["“When am I charged?”", "—", "Auction wins are charged when the auction ends. Buy Now is charged at checkout."],
 ["“Was I charged a Marketplace platform fee?”", "Buyer asks about a fee on a Marketplace order.", "There is none. Marketplace orders show items, shipping, sales tax and the card processing fee only."],
 ["“Why is my live fee different each time?”", "2% capped at $5 on the first 5 purchases in a stream.", "Explain the rule; the 6th purchase onward has no platform fee."],
 ["“My commission is more than 5%.”", "Seller passed $500 in sales this week.", "Explain 5% up to $500 and 8% above, resetting Monday 12:00 am Eastern."],
 ["“Why didn't I get the 3% rate?”", "Seller was not enrolled in the introductory offer.", "The offer is not automatic. Staff enroll eligible sellers in Fraud & Security → Promotions; pass the request to an admin."],
 ["“Why is only part of my money available?”", "Payout level by lifetime delivered orders.", "Explain: 10% at first, 30% at 50 deliveries, 70% at 75, 95% at 100; 5% stays reserved; 4-hour wait after delivery. No date unlocks the rest. Check for a hold on the order."],
 ["“My envelope order hasn't paid out.”", "Card order under $20 mailed without tracking.", "Check the seller marked it as mailed. It releases when the buyer confirms or after 14 days."],
 ["“My order was cancelled by itself.”", "Seller did not ship within 72 hours after the ship-by date.", "Check the buyer's money was actually returned; refund by hand if not. Explain the late-shipping flag to the seller."],
 ["“How long does a live seller have to ship?”", "—", "3 business days after payment, the same as Marketplace."],
 ["“Can I return this?”", "Buyer wants to send an item back.", "There is no returns process. If the item is not as described, damaged or missing, open a dispute within the time limits."],
 ["“Can I appeal a dispute decision?”", "A first decision has been recorded.", "Yes. Buyer and seller may each appeal up to three times: two different administrators, then the owner, whose decision is final. Take the request through Support and follow SOP 11."],
 ["“The seller asked me to pay by another app.”", "Off-platform payment request.", "Tell the buyer not to pay. Ask them to report the message. Review the seller."],
 ["“My camera won't connect.”", "Browser has not been given camera permission, or another app is using the camera.", "Allow camera and microphone, close other camera apps, reload. Try the phone-camera link or OBS."],
 ["“Viewers can't see my stream.”", "Stream is connecting but no video is arriving yet.", "The stream shows as live only when video arrives. Check the connection and restart the broadcast."],
 ["“My card was declined.”", "Bank refused or the extra bank check failed.", "Ask them to try again, complete the bank's check, or use another card. Staff cannot see card numbers."],
 ["“The label won't print / wrong address.”", "Address incomplete or not accepted by the carrier.", "Check the address in Order Lookup; ask the buyer to correct it. A label can be refunded only before the first scan."],
 ["“A Bazaar item says sold out.”", "Supplier stock or price changed.", "This is expected: the app rechecks the supplier at checkout. Check Admin → Bazaar Suppliers."],
 ["“My grading certificate won't verify.”", "Lookup service not connected.", "Explain the check is not available yet. Do not confirm certificates by hand."],
 ["“I want to delete my account.”", "—", "Settings → Account → Delete account, or email privacy@pullbidlive.com."],
 ["“How do I report someone?”", "—", "⋯ menu on the profile, post, message or stream → Report."],
], [26, 32, 42])

# ----------------------------------------------------------------------- 18
chapter(18, "Platform Feature & Configuration Inventory")
p("Locations are the page addresses after pullbidlive.com. “Member” means any signed-in member; “Seller” means an approved seller.")
t(["Feature or setting", "What it does", "Where", "Who", "Status", "Depends on / limits"], [
 ["Home and Discover", "Front page, department navigation, search", "/ , /discover", "Everyone", "{ACTIVE}", ""],
 ["Marketplace", "Member listings in ten departments, filters, listing pages", "/market, /marketplace/…, /shop", "Everyone", "{ACTIVE}", "10 departments"],
 ["Cart and checkout", "Multi-seller cart, on-site card form", "/cart, /checkout/return", "Member", "{ACTIVE}", "Stripe"],
 ["Offers", "Make, counter, accept, expire", "Listing page, messages", "Member", "{ACTIVE}", "1–24 hour expiry"],
 ["Timed auctions", "Bids on Marketplace listings", "Listing page", "Member", "{PARTIAL}", "Extension rule unconfirmed"],
 ["Favorites, Wishlist, Bookmarks", "Saved items and alerts", "/favorites, /wishlist, /bookmarks", "Member", "{ACTIVE}", ""],
 ["Coupons", "Discount before checkout", "Cart", "Member", "{ACTIVE}", ""],
 ["Orders", "Order history, cancel/refund request, confirm envelope received", "/orders", "Member", "{ACTIVE}", ""],
 ["Returns", "Return requests, labels and tracking", "—", "—", "{NOT IMPLEMENTED}", "Use Disputes"],
 ["Live shows", "Watch, bid, chat, tip — any permitted merchandise", "/live, /live/(id)", "Everyone to watch; Member to bid", "{ACTIVE}", "Cloudflare video"],
 ["Show scheduling", "Create and edit shows and queues", "/shows", "Seller", "{ACTIVE}", "2–10 real photos per item"],
 ["Studio", "Host controls", "/studio/(id)", "Seller", "{ACTIVE}", ""],
 ["Phone camera", "Second camera by private link", "/join-cam/…", "Host", "{ACTIVE}", ""],
 ["OBS Hub", "Broadcast software setup", "/obs-hub", "Seller", "{ACTIVE}", "Mid-show switching disabled"],
 ["Flex rooms", "Social rooms, no selling", "/live", "Member", "{ACTIVE}", "Mature gate; private rooms"],
 ["Tips and stream promotion", "Tips (10% fee); fixed promotion packages", "Live room", "Member", "{PARTIAL}", "Promotion effect unconfirmed"],
 ["PB Store / TCG NEGOTIATOR", "Company store for trading cards and TCG collectibles, fixed price", "Home, /shop", "Owner, Admin post; everyone buys", "{NOT IN USE YET}", "0 products"],
 ["PB Bazaar shopping", "Supplier retail products", "/bazaar (products, cart, checkout, orders)", "Everyone to browse", "{TEST ONLY}", "Test payments; manual fulfillment"],
 ["Bazaar store application", "Apply to open a store", "/bazaar/apply, /bazaar/dashboard", "Member", "{NOT IN USE YET}", "No partner stores"],
 ["Vault", "Collection, scan, values", "/vault", "Member", "{ACTIVE}", "Collectibles"],
 ["Collection Books", "Set completion, missing cards", "/collection, /collection/missing", "Member", "{ACTIVE}", ""],
 ["Grading lookup", "Certificate check", "/grading", "Member", "{NOT CONFIGURED}", "Needs PSA or GemRate"],
 ["PB Trade", "Trades and discovery", "/trades, /trades/discover", "Member", "{ACTIVE}", "Each side buys own label"],
 ["Sell and bulk sell", "Create listings", "/sell, /sell/bulk", "Seller", "{ACTIVE}", "2–10 real photos"],
 ["My Listings", "Manage listings, boosts", "/my-listings", "Seller", "{ACTIVE}", ""],
 ["Store dashboard", "Seller orders and commission", "/store", "Seller", "{ACTIVE}", ""],
 ["Storefront", "Public seller page", "/seller/(username)", "Everyone", "{ACTIVE}", ""],
 ["Shipping prep and analytics", "Labels, packing, performance", "/seller/shipping (and analytics)", "Seller", "{ACTIVE}", "Shippo"],
 ["Seller insights and insurance", "Reports, claims", "/seller/insights, /seller/insurance", "Seller", "{ACTIVE}", ""],
 ["Payouts", "Balance, holds, withdrawals, payout levels", "/payouts", "Seller", "{ACTIVE}", "10 / 30 / 70 / 95%; 5% reserved; withdrawals off in preview"],
 ["Ship-by deadline", "3 business days; reminder; late flag; 72-hour cancellation", "Automatic", "—", "{ACTIVE}", "Refund after auto-cancel needs a manual check"],
 ["Carrier acceptance scan rule", "Scan within 24–48 hours", "—", "—", "{NOT IMPLEMENTED}", "Owner still finalizing"],
 ["Buyer delivery upgrades", "Faster or tracked delivery choice", "Checkout", "Member", "{TEST ONLY}", ""],
 ["Shipping-shortfall deduction and debt record", "Recover label undercharges", "—", "—", "{PREPARED – NOT ACTIVE}", "Owner approval + payment review"],
 ["Own-stamp $0.80 credit", "Credit card-envelope postage to the seller", "—", "—", "{PREPARED – NOT ACTIVE}", "Payment review"],
 ["Local pickup", "City/ZIP handoff with 6-digit code", "Listing and checkout", "Verified sellers", "{ACTIVE}", "Marketplace only"],
 ["Freight", "Pallet/truck shipping", "—", "—", "{NOT IMPLEMENTED}", ""],
 ["Disputes", "Open and follow disputes", "/disputes", "Member", "{NOT IN USE YET}", "0 cases so far; late filing not blocked automatically"],
 ["Dispute appeals", "Three appeals per side; two administrators, then owner", "Rules only — no screen", "Buyer, Seller; Admin, Owner", "{PARTIAL}", "Rules active; filing and review screens not built"],
 ["Account-limit appeals", "Appeal an account limit", "/appeals", "Member", "{ACTIVE}", "Human review"],
 ["Support", "Help answers and tickets", "/support", "Member", "{ACTIVE}", ""],
 ["Personal profile", "Social identity", "/@username, /profile", "Member", "{PARTIAL}", "Visitor release switch unread"],
 ["Feed, stories, show-off", "Social posting", "/feed, /stories, /showoff", "Member", "{ACTIVE}", ""],
 ["Messages", "Direct messages", "/messages", "Member", "{ACTIVE}", ""],
 ["Communities", "12 collector hubs", "/communities", "Member", "{ACTIVE}", ""],
 ["Arena, quests, rewards", "Game and daily rewards", "/arena, /quests, /rewards", "Member", "{ACTIVE}", ""],
 ["Tutorials", "Videos and tours", "/tutorials", "Everyone", "{ACTIVE}", ""],
 ["Settings", "10 sections", "/settings", "Member", "{ACTIVE}", ""],
 ["Passkeys and two-step sign-in", "Stronger sign-in", "Sign-in, Profile", "Member; required for staff", "{ACTIVE}", ""],
 ["Legal pages", "8 published documents", "/legal/…", "Everyone", "{ACTIVE}", "4 corrected Dec 1; live at next publish"],
 ["Status page", "Platform health", "/status", "Everyone", "{ACTIVE}", ""],
 ["Admin portal", "25 tabs (Chapter 13)", "/admin", "Staff by role", "{ACTIVE}", "Two-step required"],
 ["Control Center", "Administration overview", "/admin-control", "Owner, Admin", "{PARTIAL}", "Preview only"],
 ["Finance", "Owner money dashboard", "/admin/finance", "Owner", "{ACTIVE}", ""],
 ["Bazaar admin", "Stores, catalog, Shopify, orders", "/admin/bazaar…", "Owner, Admin", "{ACTIVE}", ""],
 ["Other admin tools", "Boosts, trades, vehicles, identity audit, push, wheel, performance, recovery, shipping health, insurance claims, checkout test", "/admin/…", "Owner, Admin", "{ACTIVE}", ""],
 ["Moderator and Support workspaces", "Limited staff views", "/admin", "Moderator, Support", "{NOT IN USE YET}", "No accounts assigned"],
 ["Introductory 3% offer", "14 days, $3,000 cap", "Fraud & Security → Promotions", "Owner, Admin", "{ACTIVE}", "Staff must enroll each seller"],
 ["VIP credit", "Week of $6,500+ back to 5%", "Admin → VIP Reviews", "Owner, Admin", "{ACTIVE}", "Manual review; 14-day delivery window"],
 ["Vault per-card privacy screen", "New privacy controls", "Preview page", "Owner", "{PREPARED – NOT ACTIVE}", "Does not save"],
], [16, 21, 19, 11, 17, 16])

# ----------------------------------------------------------------------- 19
chapter(19, "Outstanding Issues & Recommendations")
h2("19.1 Needs the owner's attention first")
t(["#", "Finding", "Why it matters", "Recommendation"], [
 ["1", "The public site is set to Stripe's live account, while the standing instruction is that Stripe stays in test mode. The preview copy uses test mode. Nothing was changed.", "Real cards can be charged on the public Marketplace and Live checkout.", "Owner to confirm which is intended."],
 ["2", "When an order is cancelled automatically for late shipping, the buyer is told it was refunded, but no step was found that returns the money.", "A buyer could be told they were refunded and never receive the money.", "Have every automatic cancellation checked and refunded by hand now; approve a fix to the automatic job."],
 ["3", "Dispute appeals have full rules but no screens. Members cannot file one and staff cannot assign or decide one in the app.", "The published policy promises a right that cannot yet be exercised in the app.", "Approve building the member and staff appeal screens before the first real dispute."],
 ["4", "The stored appeal rules let a person review only one appeal per dispute. The owner therefore cannot give a final Appeal 3 to both the buyer and the seller on the same dispute, and cannot review an appeal on a dispute the owner first decided.", "The written policy (three appeals for each side, owner final) cannot always be carried out.", "Decide how the rule should treat the owner at Appeal 3; keep the owner out of first decisions."],
 ["5", "Staffing for appeals: three administrators exist. One dispute where both sides appeal twice needs four different administrators for the appeals, besides whoever made the first decision.", "Appeals could stall.", "Add administrators, or decide how reviewers are shared between the two sides."],
 ["6", "Corrected legal wording is in the working copy only. Agreement version numbers were not raised.", "Customers still read the old wording until the site is published; existing members are not asked to accept the new wording.", "Authorize a publish; decide whether to raise the versions so members re-accept."],
 ["7", "Sales tax is collected by the platform from a simplified table of state rates. Registration and payment of that tax to the states were not reviewed.", "Rates may be wrong for some locations; the platform holds tax it must account for.", "Get tax advice; decide on a full tax service for Marketplace and Live."],
 ["8", "The last 5% is permanently reserved under the verified current implementation.", "Sellers must understand it does not unlock with time or deliveries.", "Keep this disclosure clear. Any future reserve-policy change needs separate approval."],
 ["9", "Four demo streams from May 2026 are still marked live.", "They may be shown to visitors as live shows.", "End them from Admin → Recovery."],
 ["10", "No moderator or support accounts exist; three admins hold full access.", "Day-to-day work needs full-access accounts.", "Create limited accounts before adding team members."],
 ["11", "No real order, dispute or appeal has run under the current rules.", "Rules are tested but unproven with real customers.", "Run one full practice order, dispute and appeal with test accounts."],
], [5, 41, 26, 28], first_bold=False)
h2("19.2 Resolved since Version 1.0")
b(["Payout release: confirmed and documented (Chapter 7.3).",
   "Dispute appeal levels: confirmed and documented (Chapter 10.4).",
   "Introductory 3% offer: confirmed active with staff enrollment (Chapter 8.1).",
   "Late dispute filing: confirmed that the app does not block it (Chapter 10.1).",
   "Ship-by conflict for live wins: the published wording now says 3 business days, matching the app. Waiting for publish.",
   "Fee, commission and tax wording on the legal pages: corrected to match the app. Waiting for publish."])
h2("19.3 Incomplete or unavailable")
b(["Returns process. {NOT IMPLEMENTED} A 3-day return-request policy is still being finalized.",
   "Carrier acceptance scan within 24–48 hours. {NOT IMPLEMENTED} Still being finalized.",
   "Dispute appeal screens and an appeal time limit. {NOT IMPLEMENTED}",
   "Automatic rejection of late disputes. {NOT IMPLEMENTED}",
   "Freight shipping. {NOT IMPLEMENTED}",
   "Combining Live and Marketplace orders from one seller into one shipment. {NOT IMPLEMENTED}",
   "Numbered strike policy and a fixed seller response deadline in disputes. {NOT IMPLEMENTED}",
   "Grading certificate lookup. {NOT CONFIGURED}",
   "Buyer delivery upgrades on real orders. {TEST ONLY} A full paid test with a second buyer account has not been done.",
   "PB Bazaar real payments and automatic supplier ordering. {TEST ONLY}",
   "PB Store / TCG NEGOTIATOR has no products. {NOT IN USE YET}",
   "Shipping-shortfall deduction, shipping-debt record and the $0.80 own-stamp credit. {PREPARED – NOT ACTIVE}",
   "Vault per-card privacy screen and the new profile and store design studios keep some changes on screen only. {PREPARED – NOT ACTIVE}",
   "Marketplace department count: ten in the app; plans mention eleven.",
   "Communities exist only for collector topics; none for the other departments."])
h2("19.4 Could not be verified")
b(["Whether the personal-profile visitor switch is currently on.",
   "Whether the beta access gate is blocking new visitors.",
   "Whether phone and selfie verification are enforced for sellers.",
   "Real-time AI moderation of live video.",
   "The current Marketplace timed-auction extension rule.",
   "What stream promotion packages deliver.",
   "Whether live-show discovery and topic tags cover all ten departments.",
   "iPhone push notifications and app-store release status.",
   "Whether processing fees are kept back on refunds.",
   "How the “Resolved – rebook” dispute stage is handled."])
h2("19.5 Security notes")
b(["The preview copy and the public site share one set of data. Testing in preview touches real records; safeguards block payouts and live payment changes there, but care is still needed.",
   "A large group of prepared security and payment changes is stored for review and not yet applied. The owner should schedule a review of what is still waiting.",
   "Staff accounts should each belong to one named person, with two-step sign-in, and be removed the day someone leaves. {PROPOSED}"])
h2("19.6 Recommended next steps {PROPOSED}")
n(["Confirm the Stripe live/test decision (19.1 #1).",
   "Check for automatically cancelled orders and approve a fix so the refund is issued with the cancellation (19.1 #2).",
   "Approve the dispute appeal screens and settle the owner and staffing questions (19.1 #3–5).",
   "Authorize publishing the corrected legal pages and decide on re-acceptance (19.1 #6).",
   "Finalize the returns and carrier-scan policies, then have them built and published together.",
   "Create moderator and support accounts and walk them through Chapter 16.",
   "Run one full practice order, dispute, appeal and envelope order with test accounts.",
   "Decide on PB Bazaar launch and PB Store / TCG NEGOTIATOR stocking.",
   "Connect a grading lookup service or hide the page.",
   "Review this handbook every quarter and after any fee or policy change."])

# ----------------------------------------------------------------------- Appendices
appendix("A", "Glossary")
t(["Term", "Meaning"], [
 ["Appeal (dispute)", "A request to have a dispute decision reviewed again. Up to three per side: two different administrators, then the owner."],
 ["Approved Seller", "A member allowed to sell after the identity check and admin approval."],
 ["Boost", "Paid or free promotion that shows a listing more often in the feed."],
 ["Break", "A live event where sealed product is opened and the contents are split among buyers who bought slots."],
 ["Buy Now", "Purchase at a fixed price."],
 ["Chargeback", "A buyer asks their bank to reverse a card payment."],
 ["Collection Book", "A set-by-set view of how complete a collection is."],
 ["Commission", "The share of a sale the platform keeps from the seller: 5% then 8% each week."],
 ["Department", "One of the ten Marketplace categories, such as Automotive, Electronics or Fashion."],
 ["Dispute", "A formal complaint about an order, handled by staff."],
 ["Envelope order", "Trading cards under $20 mailed in a stamped envelope without tracking."],
 ["Flex room", "A social live room where nothing is sold."],
 ["Hold", "Money or an account action paused until staff review it."],
 ["Instant-win price", "A price set by the host that lets a buyer win a live item immediately."],
 ["Listing", "An item a member offers for sale on Marketplace."],
 ["Live", "Livestream shopping and auctions for any permitted merchandise."],
 ["Marketplace", "The multi-category member-to-member marketplace."],
 ["OBS", "Free broadcast software used for professional multi-camera streams."],
 ["Off-platform", "Paying or arranging a sale outside PullBid Live. Not allowed."],
 ["Passkey", "Signing in with a fingerprint, face or device PIN instead of a password."],
 ["Payout", "Money sent from a seller's PullBid Live balance to their bank."],
 ["Payout level", "Starter, Bronze, Silver or Gold: 10%, 30%, 70% or 95% of each delivered order's earnings can be withdrawn, by lifetime deliveries. 5% stays reserved."],
 ["PB Bazaar", "The separate retail marketplace of supplier-sourced consumer products, fixed price."],
 ["PB Store / TCG NEGOTIATOR", "The company's own trading-card and TCG collectibles store, fixed price. Shown as “PB Store” in the app."],
 ["PB Trade", "Item-for-item trading between members' Vaults."],
 ["Pre-bid", "A bid placed on a live-show item before it comes up."],
 ["Preview", "The private working copy of the site used for testing."],
 ["Shill bidding", "Bidding on your own item, or having someone do it, to raise the price. Prohibited."],
 ["Shippo", "The service used for shipping prices, labels and tracking."],
 ["Slab", "A card sealed in a hard case by a grading company."],
 ["Stripe", "The payment company that handles cards, identity checks and payouts."],
 ["Sudden death", "The final stage of a live auction after three last-second extensions."],
 ["Top loader", "A rigid plastic sleeve that protects a single card."],
 ["Trusted Seller", "Badge earned with 25+ delivered orders and 95%+ fulfillment."],
 ["Two-step sign-in", "A second code from an authenticator app, required for staff."],
 ["Vault", "A member's record of their own collectibles."],
 ["VIP week", "A week with $6,500 or more in delivered sales, earning a credit down to 5% after review."],
], [28, 72])

appendix("B", "Completeness Review")
p("What was reviewed for Version 1.0: every page of the app (about 130), the app's rule files, the stored settings and record counts, the list of connected services (names only, never their keys), Stripe's go-live checklist and the list of automatic jobs. For Version 1.1 the audit findings were rechecked against the stored payout, appeal, fee, tax and shipping rules, the record counts and the list of automatic jobs. No fee, payout, payment or dispute rule was changed; only the wording of four legal pages was corrected.")
t(["Section", "Coverage", "What could not be fully documented"], [
 ["2 Accounts", "Mostly complete", "Beta gate state; phone/selfie enforcement."],
 ["3 Marketplace", "Mostly complete", "Timed-auction extension rule; no returns process exists."],
 ["4 Live", "Mostly complete", "AI moderation of video; stream promotion effect; category coverage of show tags."],
 ["5 PB Store & Bazaar", "Complete", "PB Store has no real use to observe."],
 ["6 Vault", "Mostly complete", "Grading lookup not connected."],
 ["7 Seller Hub", "Complete", "Payout levels confirmed. The reserved 5% has no release step."],
 ["8 Fees", "Mostly complete", "Refund fee handling; promotion packages."],
 ["9 Shipping", "Complete", "Freight does not exist."],
 ["10 Protection", "Mostly complete", "No real disputes or appeals; appeal screens do not exist; no strike system exists."],
 ["12 Security", "Mostly complete", "Travel thresholds not reviewed; detection details left out on purpose."],
 ["13 Administration", "Complete", "Moderator and support workspaces untested by real staff."],
 ["14 Settings & integrations", "Mostly complete", "Insurance provider switching; iPhone push; app-store status."],
 ["15 Policies", "Complete for what is published", "Several policies do not exist yet."],
 ["16 Procedures", "Proposed", "Written for this handbook; need owner adoption."],
 ["18 Inventory", "Complete at feature level", "Not every individual screen control is listed."],
 ["1 Overview, 11 Community, 17 Troubleshooting, 19 Issues", "Complete", "—"],
], [24, 24, 52], compact=True)
p("No customer screenshots are included. Diagrams are step charts. Figures are a December 1, 2026 snapshot and will change.")
t(["Reviewed and approved by (owner)", "Date", "Version"], [["________________________", "____________", "Version 1.1"]], [50, 25, 25], first_bold=False)

# ======================================================================= BUILD
def build(out):
    doc = Doc(out, pagesize=letter, leftMargin=M, rightMargin=M, topMargin=58, bottomMargin=54,
              title="PullBid Live — " + TITLE + " v" + VERSION, author="PullBid Live", subject="Internal team handbook")
    body = Frame(M, 54, CW, H - 58 - 54, id="body", leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc.addPageTemplates([PageTemplate(id="cover", frames=[Frame(M, M, CW, H - 2 * M)], onPage=cover),
                          PageTemplate(id="body", frames=[body])])
    doc.multiBuild(S, canvasmaker=NumCanvas)

if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "/tmp/hb/handbook.pdf")
