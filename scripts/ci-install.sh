#!/usr/bin/env bash
# Shared dependency install for the Codemagic iOS and Android workflows.
# Bun blocks dependency install scripts unless they are trusted; esbuild needs its script to fetch the
# platform binary the web build uses. package.json trusts esbuild, and this script still recovers and
# verifies the binary so a blocked script can never fail or silently break the build.
set -euo pipefail
BUN_VERSION="${BUN_VERSION:-1.4.5}"   # same Bun that wrote bun.lockb
if ! command -v bun >/dev/null 2>&1 || [ "$(bun --version)" != "$BUN_VERSION" ]; then
  npm install -g "bun@${BUN_VERSION}"
fi
if ! bun install --frozen-lockfile; then
  echo "bun install reported a problem; retrying without dependency install scripts"
  bun install --frozen-lockfile --ignore-scripts
fi
# Run esbuild's own installer for every copy (safe to repeat; it only fetches the matching platform binary).
find node_modules -type f -path '*/esbuild/install.js' -not -path '*/.cache/*' | while read -r f; do
  (cd "$(dirname "$f")" && node install.js)
done
node -e "const r=require('esbuild').transformSync('let a=1');if(!r.code)process.exit(1);console.log('esbuild ready', require('esbuild').version)"
