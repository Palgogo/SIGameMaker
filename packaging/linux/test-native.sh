#!/usr/bin/env bash
# Run as an ordinary user against the actually installed native executable.
# Multiple invocations retain the neutral test workspace across package replacement.
set -euo pipefail
export SIGAMEMAKER_PORT=4198
export SIGAMEMAKER_DATA_DIR="$1/state"
phase="$2"
expected="$3"
bin="${SIGAMEMAKER_TEST_BIN:-sigamemaker}"
base="http://127.0.0.1:$SIGAMEMAKER_PORT"
header='X-Quiz-Workspace: 1'
prefix="$(dirname -- "$(dirname -- "$(readlink -f -- "$(command -v "$bin")")")")"
runtime="$prefix/lib/sigamemaker/runtime/bin/node"
mkdir -p "$1"
test "$("$bin" --version)" = "$expected"
"$bin" --build-info | grep -q '"source_sha"'
if [[ $phase == initialize ]]; then
 # Unknown paths are not overwritten or adopted.
 mkdir -p "$1/unknown"; printf 'untouched' > "$1/unknown/sentinel"
 if SIGAMEMAKER_DATA_DIR="$1/unknown" "$bin" run; then exit 1; fi
 test "$(cat "$1/unknown/sentinel")" = untouched
 mkdir -p "$1/offline"; printf 'neutral offline data' > "$1/offline/sentinel"
 printf '%s\n' SIGAMEMAKER_PREVIEW_V1 > "$1/offline/.sigamemaker-preview-v1"
 "$bin" copy-data "$1/offline" --confirm-stopped
 if "$bin" copy-data "$1/offline" --confirm-stopped; then exit 1; fi
 test "$(cat "$1/offline/sentinel")" = 'neutral offline data'
 cmp "$1/offline/sentinel" "$SIGAMEMAKER_DATA_DIR/sentinel"
 test -f "$1/offline/.sigamemaker-preview-v1"
 test ! -e "$SIGAMEMAKER_DATA_DIR/.sigamemaker-preview-v1"
fi
"$bin" run >"$1/server.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do
 if curl -fsS -H "$header" "$base/api/workspace" >"$1/catalog.json"; then break; fi
 kill -0 "$pid"; sleep .2
done
curl -fsS "$base/" >"$1/index.html"; grep -q 'SIGameMaker' "$1/index.html"
# Another process cannot open the same workspace even with different port.
if SIGAMEMAKER_PORT=4199 "$bin" run; then exit 1; fi
if [[ $phase == initialize ]]; then
 grep -q '"migrated":false' "$1/catalog.json"
 curl -fsS -H "$header" -H 'Content-Type: application/json' -d '{"legacyRevision":0}' "$base/api/workspace/migrate" >"$1/migration.json"
 curl -fsS -H "$header" -H 'Content-Type: application/json' -d '{"name":"Packaging test","current":{"id":"pack","name":"Packaging test","author":"","description":"","difficulty":0,"language":"en-US","rounds":[{"id":"round","name":"Round","type":"standard","themes":[{"id":"theme","name":"Theme","questions":[{"id":"question","type":"simple","price":100,"answer":"Neutral answer","alternatives":"","wrong":"","source":"","comment":"","steps":[{"id":"clue","type":"text","value":"Neutral clue","duration":0,"wait":true},{"id":"timer","type":"answer","duration":0,"wait":true}]}]}]}]},"media":[],"merge":null}' "$base/api/workspace/drafts" >"$1/draft.json"
 id="$("$runtime" -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).id' "$1/draft.json")"
 rev="$("$runtime" -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).revision' "$1/draft.json")"
 payload="{\"revision\":$rev,\"operations\":[{\"op\":\"insertRevealText\",\"questionId\":\"question\",\"value\":\"Neutral visible explanation\"}],\"dryRun\":false}"
 curl -fsS -H "$header" -H 'Content-Type: application/json' -d "$payload" "$base/api/workspace/drafts/$id/apply" >"$1/reveal.json"
 grep -q 'Neutral visible explanation' "$1/reveal.json"

else
 grep -q '"migrated":true' "$1/catalog.json"
 grep -q 'Packaging test' "$1/catalog.json"
 cmp "$1/offline/sentinel" "$SIGAMEMAKER_DATA_DIR/sentinel"
fi
grep -q 'Packaging test' <(curl -fsS -H "$header" "$base/api/workspace")
id="$("$runtime" -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).id' "$1/draft.json")"
curl -fsS -H "$header" "$base/api/workspace/drafts/$id" >"$1/live-draft.json"
"$runtime" -e 'const q=JSON.parse(require("fs").readFileSync(process.argv[1])).current.rounds[0].themes[0].questions[0]; if(q.answer!=="Neutral answer"||q.steps.at(-1).value!=="Neutral visible explanation"||q.revealMode!=="custom")process.exit(1)' "$1/live-draft.json"
kill "$pid"; wait "$pid" || true
trap - EXIT
test -f "$SIGAMEMAKER_DATA_DIR/workspace.json"
printf 'PASS %s, retained neutral data, lock, private editor served\n' "$phase"
