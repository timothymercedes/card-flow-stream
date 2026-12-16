#!/usr/bin/env bash
# Builds the standalone team test bundle from the committed draft: an allow-listed copy of the app, the database baseline
# for an empty backend, example data and instructions. Reads the repository and this draft's database structure; writes
# only to the folder given (default /tmp/team-test-bundle). Never touches the main version or any other backend.
set -euo pipefail
OUT="${1:-/tmp/team-test-bundle}"; NAME="pullbid-live-team-testing"; S="$OUT/$NAME"; HERE="$(cd "$(dirname "$0")" && pwd)"
[ -z "$(git status --porcelain)" ] || { echo "Commit first: the bundle is made from the committed draft."; exit 1; }
rm -rf "$OUT"; mkdir -p "$S"
# 1. The app, by allow-list. Anything not named here stays behind (rehearsals, older documents, one-off scripts, phone-app
#    build files, env files, earlier database change files).
git archive HEAD -- src public db drizzle/schema.ts drizzle.config.ts supabase/functions \
  docs/development/team-test-setup.md docs/development/team-test-guide.md docs/development/team-test-checklist.md \
  package.json bun.lockb package-lock.json bunfig.toml tsconfig.json vite.config.ts vitest.config.ts eslint.config.js components.json \
  tailwind.config.ts wrangler.jsonc .prettierrc .prettierignore .gitignore AGENTS.md | tar -x -C "$S"
# Tests that read files which stay behind are not carried (listed with the reason in VERIFICATION.txt).
while read -r t; do [ -z "$t" ] || rm -f "$S/$t"; done < <(grep -v '^#' "$HERE/tests-not-carried.txt" 2>/dev/null || true)
# 2. Database: the baseline for an empty backend, example data, and the list of changes it already contains.
mkdir -p "$S/database/history" "$S/database/fixtures" "$S/drizzle/migrations/meta"
python3 "$HERE/build_schema.py" "$S/database/baseline" >/dev/null
cp db/seed.sql "$S/database/fixtures/01_settings_and_example_catalog.sql"; cp "$HERE/02_team_accounts.sql" "$S/database/fixtures/"
printf '01_settings_and_example_catalog.sql\n' > "$S/database/fixtures/ORDER.txt"
printf '{\n  "version": "7",\n  "dialect": "postgresql",\n  "entries": []\n}\n' > "$S/drizzle/migrations/meta/_journal.json"
python3 - "$S/database/history/APPLIED-CHANGES.txt" <<'PY'
import json, sys, datetime
e = json.load(open("drizzle/migrations/meta/_journal.json"))["entries"]
with open(sys.argv[1], "w") as f:
    f.write(f"The baseline contains these {len(e)} database changes, in the order they were applied (name, date).\nTheir statements are consolidated into database/baseline; they are not replayed.\n\n")
    for x in e: f.write(f"{x['tag']}  {datetime.datetime.fromtimestamp(x['when']/1000, datetime.timezone.utc):%Y-%m-%d}\n")
PY
# 3. Instructions and setting names (names only, no values).
cp "$HERE/START-HERE.md" "$S/START-HERE.md"; cp "$HERE/VERIFICATION.txt" "$S/VERIFICATION.txt"
printf '# Names only. Values are stored in Project Settings -> Secrets of the team test project, never in a file.\n# The backend address and browser key are written by the new project itself.\nTEAM_TEST_ENVIRONMENT=\nTEAM_TEST_PUBLIC_ORIGIN=\nSTRIPE_TEST_SECRET_KEY=\nSTRIPE_TEST_PUBLISHABLE_KEY=\nSTRIPE_TEST_PLATFORM_WEBHOOK_SECRET=\nSTRIPE_TEST_WEBHOOK_SECRET=\nSHIPPO_API_KEY=\nTEST_EMAIL_RECIPIENTS=\nCRON_SECRET=\n' > "$S/.env.example"
{ printf '# TEAM TEST COPY: this project is the separate "PullBid Live - Team Testing" environment. Read START-HERE.md first.\n# Test keys only; never a real-money key, never rows from the live app, never publish to a custom domain.\n\n'; cat "$S/AGENTS.md"; } > "$S/AGENTS.tmp" && mv "$S/AGENTS.tmp" "$S/AGENTS.md"
printf 'draft version: %s\nbuilt: %s\n' "$(git rev-parse HEAD)" "$(date -u +%FT%TZ)" > "$S/VERSION.txt"
# 4. Privacy and credential scan of everything staged. Any hit stops the build.
python3 "$HERE/scan.py" "$S"
# 5. Archive.
(cd "$OUT" && find "$NAME" -type f | sort > FILES.txt && zip -q -r -X "$NAME.zip" "$NAME" && sha256sum "$NAME.zip" > "$NAME.zip.sha256")
echo "files: $(wc -l < "$OUT/FILES.txt")   zip: $(du -h "$OUT/$NAME.zip" | cut -f1)   unpacked: $(du -sh "$S" | cut -f1)"
