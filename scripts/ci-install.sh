#!/usr/bin/env bash
# Shared dependency install for the Codemagic iOS and Android workflows.
# Bun blocks dependency install scripts unless they are trusted; esbuild needs its script to fetch the
# platform binary the web build uses. package.json trusts esbuild, and this script still recovers and
# verifies the binary so a blocked script can never fail or silently break the build.
set -euo pipefail
BUN_VERSION="${BUN_VERSION:-1.4.5}"   # same Bun that wrote bun.lockb
if ! command -v bun >/dev/null 2>&1 || [ "$(bun --version 2>/dev/null)" != "$BUN_VERSION" ]; then
  npm install -g "bun@${BUN_VERSION}"
  # The npm "bun" package ships a placeholder that only Bun's own install script replaces with the real
  # program. When npm skips install scripts (Codemagic builds #37/#38: "Bun's postinstall script was not
  # run"), run that one script by hand. It only links the pinned @oven/bun-* binary npm already fetched.
  if ! bun --version >/dev/null 2>&1; then
    echo "npm skipped Bun's install script; running it now"
    (cd "$(npm root -g)/bun" && node install.js)
    hash -r
  fi
fi
if [ "$(bun --version 2>/dev/null)" != "$BUN_VERSION" ]; then
  echo "Bun $BUN_VERSION is not usable after install (found: $(bun --version 2>&1 | head -1))" >&2
  exit 1
fi
echo "bun ready $(bun --version)"
if ! bun install --frozen-lockfile; then
  echo "bun install reported a problem; retrying without dependency install scripts"
  bun install --frozen-lockfile --ignore-scripts
fi
# Run esbuild's own installer for every copy (safe to repeat; it only fetches the matching platform binary).
find node_modules -type f -path '*/esbuild/install.js' -not -path '*/.cache/*' | while read -r f; do
  (cd "$(dirname "$f")" && node install.js)
done
node -e "const r=require('esbuild').transformSync('let a=1');if(!r.code)process.exit(1);console.log('esbuild ready', require('esbuild').version)"
