// Writes the campaign kit files (email, copy sheet, checklist) from src/lib/launchCampaign.ts. Run: bun scripts/app-launch/export.ts [outDir]
import { mkdirSync, writeFileSync } from "node:fs";
import { LAUNCH_CAMPAIGN, LAUNCH_CHECKLIST, LAUNCH_COPY as C, storeCtas } from "../../src/lib/launchCampaign";

const out = process.argv[2] ?? "docs/app-launch";
mkdirSync(out, { recursive: true });
const ctas = storeCtas(LAUNCH_CAMPAIGN);
const e = C.email;
const EMAIL_REQUIREMENTS = [
  "Sender name and From address: MISSING (pullbidlive.com is verified for the app's own notices only; a marketing sender must be set up in the sending service).",
  "Reply-to address that someone reads: MISSING.",
  "Working unsubscribe link in the footer: MISSING (the sending service supplies it).",
  "Business legal name and postal mailing address in the footer: MISSING.",
  "Sending service for marketing email: MISSING. The app's built-in email is for account and order notices and cannot send announcements.",
  "Recipient list limited to people who agreed to marketing email: MISSING.",
  "Send only after both store listings are public; then replace the two Coming soon boxes with the real store links.",
];
const badge = (c: (typeof ctas)[number]) => {
  const box = `<span style="display:inline-block;border:1px solid #33415a;border-radius:10px;padding:8px 16px;margin:0 4px 8px;color:#f4f6fa;font-weight:700;font-size:15px;line-height:1.2;text-decoration:none"><span style="display:block;font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#f2c14e">${c.note}</span>${c.label}</span>`;
  return c.href ? `<a href="${c.href}" style="text-decoration:none">${box}</a>` : box;
};
writeFileSync(`${out}/email-announcement.html`, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e.subject}</title></head>
<body style="margin:0;background:#0b1220;font-family:Arial,Helvetica,sans-serif;color:#f4f6fa">
<div style="display:none;max-height:0;overflow:hidden">${e.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b1220"><tr><td align="center" style="padding:24px 12px">
<!-- DRAFT NOTICE: delete this whole table before sending -->
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#3a2c05;border:2px dashed #f2c14e;border-radius:10px;margin-bottom:16px"><tr><td style="padding:14px 18px;font-size:13px;line-height:1.5;color:#fde9a8">
<strong>DRAFT — NOT READY TO SEND. Remove this box before sending.</strong><br>${EMAIL_REQUIREMENTS.map((r, i) => `${i + 1}. ${r}`).join("<br>")}</td></tr></table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#131c2e;border:1px solid #27324a;border-radius:14px">
<tr><td style="padding:28px 28px 8px"><img src="https://pullbidlive.com/logo.png" width="153" height="153" alt="PullBid Live" style="display:block;border:0"></td></tr>
<tr><td style="padding:8px 28px 0"><p style="margin:0;color:#19c08a;font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">${C.eyebrow}</p>
<h1 style="margin:10px 0 0;font-size:28px;line-height:1.15;color:#ffffff">${e.heading}</h1></td></tr>
<tr><td style="padding:16px 28px 0;font-size:16px;line-height:1.55;color:#c9d1de"><p style="margin:0 0 14px">${e.intro}</p>
<ul style="margin:0 0 14px;padding-left:20px">${e.bullets.map((b) => `<li style="margin-bottom:6px">${b}</li>`).join("")}</ul>
<p style="margin:0">${e.closing}</p></td></tr>
<tr><td style="padding:22px 28px 6px"><a href="https://pullbidlive.com" style="display:inline-block;background:#19c08a;color:#0b1220;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px">${e.cta}</a></td></tr>
<tr><td style="padding:18px 24px 6px">${ctas.map(badge).join("")}</td></tr>
<tr><td style="padding:10px 28px 26px;font-size:12px;line-height:1.5;color:#8b97ab">${C.tagline}<br>
<a href="https://pullbidlive.com/legal/privacy" style="color:#8b97ab">Privacy</a> · <a href="https://pullbidlive.com/support" style="color:#8b97ab">Support</a><br>
<strong style="color:#f2c14e">[UNSUBSCRIBE LINK — REQUIRED, MISSING]</strong><br>
<strong style="color:#f2c14e">[BUSINESS NAME AND POSTAL ADDRESS — REQUIRED, MISSING]</strong></td></tr>
</table></td></tr></table></body></html>
`);
writeFileSync(`${out}/campaign-copy.md`, `# PullBid Live app launch — campaign copy

Status: **${LAUNCH_CAMPAIGN.status}** · Store buttons: ${ctas.map((c) => `${c.label} — ${c.note}`).join(" · ")}

## Website hero
- Eyebrow: ${C.eyebrow}
- Headline: ${C.headline}
- Short headline (hero image): ${C.shortHeadline}
- Supporting line: ${C.sub}
- Tagline: ${C.tagline}
- Web button: ${C.webCta}

## What it is
${C.pillars.map((p) => `- **${p.title}** — ${p.body}`).join("\n")}

## The three divisions (keep them distinct)
${C.divisions.map((d) => `- **${d.name}** (${d.tag}) — ${d.body}`).join("\n")}

## Social square (1080×1080)
- Headline: ${C.social.square.headline}
- Line: ${C.social.square.sub}
- Caption: ${C.social.square.caption}

## Vertical story / reel cover (1080×1920)
- Headline: ${C.social.story.headline}
- Line: ${C.social.story.sub}
- Caption: ${C.social.story.caption}

## Email announcement
- Subject: ${e.subject}
- Preview text: ${e.preheader}
- Heading: ${e.heading}
- Body: ${e.intro}
${e.bullets.map((b) => `  - ${b}`).join("\n")}
- Closing: ${e.closing}
- Button: ${e.cta} (https://pullbidlive.com)

### Required before the email can be sent
${EMAIL_REQUIREMENTS.map((r) => `- [ ] ${r}`).join("\n")}
`);
writeFileSync(`${out}/launch-checklist.md`, `# PullBid Live — iOS and Android launch checklist

Download buttons stay "Coming soon" until BOTH public store listings are approved.

${LAUNCH_CHECKLIST.map((g) => `## ${g.title} (${g.platform})\n${g.items.map((i) => `- [ ] ${i}`).join("\n")}`).join("\n\n")}
`);
console.log("wrote", out);
