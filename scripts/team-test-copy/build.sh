#!/usr/bin/env bash
# Builds the package that carries this draft's saved work into a separate team test copy of the main version.
# Reads the repository only; writes to the folder given (default /tmp/team-test-copy). Never touches the main version.
set -euo pipefail
OUT="${1:-/tmp/team-test-copy}"; BASE="$(git merge-base origin/main HEAD)"; HEAD_SHA="$(git rev-parse HEAD)"
rm -rf "$OUT"; mkdir -p "$OUT/migrations"
git diff --binary "$BASE" HEAD -- . ':!drizzle/migrations' ':!src/integrations/supabase/types.ts' ':!src/routeTree.gen.ts' ':!*__pycache__*' > "$OUT/draft-code.patch"
# The draft's database changes: journal entries the main version does not have, in journal order.
python3 - "$OUT" "$BASE" <<'PY'
import json, subprocess, sys, shutil
out, base = sys.argv[1], sys.argv[2]
mine = json.load(open("drizzle/migrations/meta/_journal.json"))["entries"]
main = {e["tag"] for e in json.loads(subprocess.check_output(["git", "show", f"{base}:drizzle/migrations/meta/_journal.json"]))["entries"]}
new = [e for e in mine if e["tag"] not in main]
lines = []
for n, e in enumerate(new, 1):
    name = f"{n:02d}_{e['tag'].split('_', 1)[1]}.sql"; shutil.copyfile(f"drizzle/migrations/{e['tag']}.sql", f"{out}/migrations/{name}"); lines.append(f"{name}  (draft {e['tag']})")
open(f"{out}/migrations/ORDER.txt", "w").write("\n".join(lines) + "\n"); print(len(new), "database changes")
PY
# Proof: the patch applies to the main version it was made from.
T="$(mktemp -d)"; git archive "$BASE" | tar -x -C "$T"; (cd "$T" && patch -p1 --dry-run -s < "$OUT/draft-code.patch") && echo "patch applies cleanly to $BASE"; rm -rf "$T"
printf 'main version: %s\ndraft version: %s\nbuilt: %s\n' "$BASE" "$HEAD_SHA" "$(date -u +%FT%TZ)" > "$OUT/VERSIONS.txt"
(cd "$OUT" && sha256sum draft-code.patch migrations/*.sql > SHA256SUMS)
