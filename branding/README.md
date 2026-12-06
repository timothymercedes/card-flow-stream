# PullBid Live brand files

The one place for the official PullBid Live identity. Everything here is built
from three masters in `source/` by `python3 branding/build.py`; change a master
and re-run it, never edit a generated file.

| File | What it is | Used by |
| --- | --- | --- |
| `source/full-logo-master.png` | Official promotional artwork as supplied (screenshot marks removed) | master |
| `source/website-logo-master.png` | PB + PULLBID + LIVE lettering taken from the artwork | master |
| `source/app-icon-master.png` | PB + LIVE mark taken from the artwork | master |
| `full-logo.jpg` | Full logo, 1200x1200 | marketing, share image |
| `official-logo.webp` | Owner's approved logo, byte-for-byte as supplied Dec 5 2026 (512x268); not built by build.py, never redrawn, recolored or cropped | website header, landing, sign-in page and pop-up, launch creatives (`src/lib/brand.ts`) |
| `header-logo.webp` | Owner's transparent `pullbid_logo.png`, only scaled down | website top bar (`brandHeaderLogo`) |
| `website-logo.webp`, `compact-logo.webp` | Earlier derived marks, rejected by the owner; no longer shown on the website | nothing |
| `app-icon.png` | App icon, 1024x1024, no transparency | App Store / Play listing uploads |
| `favicon.png` | Favicon, 64x64, whole official logo centred | copied to `public/favicon.png` |
| `social-share.jpg` | Link preview, 1200x630 | copied to `public/social-share.jpg` |
| `native/icon-only.png` | iOS icons source (all sizes incl. 1024 App Store icon): the whole official logo at about 78% of the square, taken from `source/full-logo-master.png` for sharpness | Codemagic iOS workflow |
| `native/icon-foreground.png`, `native/icon-background.png` | Android adaptive launcher icon | Codemagic Android workflow |
| `native/splash.png`, `native/splash-dark.png` | iOS launch screen and Android splash | both workflows |

Generated copies that must sit at fixed addresses: `public/favicon.png`,
`public/apple-touch-icon.png`, `public/icon-192.png`, `public/icon-512.png`,
`public/icon-512-maskable.png`, `public/logo.png` (linked from sent emails),
`public/social-share.jpg`, `capacitor-shell/brand-logo.webp` (phone app loading screen).

The iOS and Android projects are created during each Codemagic build, so their
per-size icons are produced there by `@capacitor/assets --assetPath branding/native`.
The file names in `native/` are fixed by that tool.

The administration portal keeps its own PB Shield mark (`src/assets/administration`).
