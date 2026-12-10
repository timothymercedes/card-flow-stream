# PullBid Live brand files

The owner approved `Glossy_Pullbid_Play_Icon_Showcase.png` on Dec 10 2026
for every public brand placement, including phone app icons.

`source/official-logo-master.png` is the exact uploaded source, retained for
native CI and fixed-address outputs. `python3 branding/build.py` rebuilds all
sizes from it, without cropping, recoloring, transparency conversion or stretching.

Website logos are imported only through `src/lib/brand.ts`, using the CDN
lossless resized pointer `src/assets/branding/pullbid-logo.webp.asset.json`.
The original upload pointer is also retained for full-resolution use. Home and
Marketplace use the same complete artwork, not a separate wordmark.

- `official-logo.webp`, `header-logo.webp`, `website-logo.webp`, `compact-logo.webp`,
  `full-logo.jpg`: resized copies for existing tooling; all show the new artwork.
- `app-icon.png`: 1024px app store input, complete artwork centred at 78% coverage.
- `native/icon-only.png`: iOS source, also 78% coverage to protect the full border.
- `native/icon-foreground.png`, `native/icon-background.png`: Android adaptive
  inputs; foreground leaves space for circular masks and the generator's inset.
- `native/splash.png`, `native/splash-dark.png`: full artwork on the original backdrop.
- `public/favicon.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`,
  `icon-512-maskable.png`, `logo.png`, `social-share.jpg`: fixed-address outputs
  for browser icons, installed web apps, email logos and social previews.
- `capacitor-shell/brand-logo.webp`: bundled offline/loading screen.

Both existing Codemagic workflows generate phone assets using
`@capacitor/assets --assetPath branding/native`. Installed native apps will
receive new launcher icons only after a new app build is distributed.

The administration portal retains its separate PB Shield identity. No bundle
identifiers, signing, authentication, payment or shipping configuration changes.
