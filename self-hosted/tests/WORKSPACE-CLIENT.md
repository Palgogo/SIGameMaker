# Opt-in workspace browser transport

`web/workspace-client.js` is an isolated transport for the actual self-hosted
editor. It is not a switch to the new UI and never writes when probing a server.

```js
import {createWorkspaceClient,isWorkspaceConflict} from './workspace-client.js';
const workspace=createWorkspaceClient();
const status=await workspace.probe(); // mode: legacy | migration | workspace
// "legacy": use existing storage.js. "migration": show explicit UI choice;
// only after approval call workspace.migrate(status.legacy_revision).
// "workspace": list/load by stable draft ID.
```

Drafts are snapshots `{id,name,revision,current,media:Map<id,Blob>,merge,originalImportId?}`.
`catalog()`, `load(id,{progress})`, `create({name,current,media,merge?,originalImportId?})`,
`save(snapshot,{progress?})`, `duplicate(id,{revision,name})`, `history(id)`,
`loadRevision(id,revision)`, and `restore(id,{revision,restoreRevision,dryRun})`
return server receipts/snapshots. Create and save use the existing Blob/Map
encoding; caller supplies the complete media index. `storeMedia(blob)` allows
an explicit early upload. SHA-256 deduplication uses bounded batch existence
checks on the new server, falls back to bounded per-hash HEAD on #4, preserves
MIME type per reference, and avoids repeated concurrent puts for identical bytes. Each fresh downloaded blob is SHA-256 verified before caching; a mismatch fails with media_corrupt and must leave the open draft untouched.
The server retains content-addressed blobs; this client never deletes them.

Save clones the caller's document at call time (Blob bytes immutable).
A revision conflict throws a `WorkspaceError` with `code='revision_conflict'`,
server revision and `localSnapshot`. Do not replace edited fields or silently
repeat the stale PUT. The UI can export the local snapshot, reload explicitly,
or ask the user to create a differently named `recoverConflict(snapshot,{name})`
copy. That operation does not edit the existing remote draft.

`watch({onCatalog,onError,intervalMs})` polls only the catalog, including revisions
and current focus context; it returns a stop function. It never writes or
auto-applies edits to an already open draft. `focus({draftId,roundId,themeId,questionId})`
uses a distinct per-instance session; `getContext({own:true})` fetches that
session. `focus({draftId:null})` clears the client focus. A #4 server without
the endpoint returns null; validation failures propagate.

Original retention is optional and explicit:
`beginImport(file,{retain:true})` SHA-256 hashes the selected bytes, checks
prior existence, uploads only when absent and starts an immutable import report.
Without retain the method returns null without reading/uploading the file.
`finishImport(id,{status,report})` requires accepted/review/failed; cancelling
may call `cancelImport(id,{report})` and records failed with reason cancelled.
An accepted report must exist before a draft can refer to its ID. A review or
failed import does not modify any draft. `importAttempt(id)` / `listImportAttempts()`
read records, `downloadOriginal(hash)` checks the resulting SHA. If network
fails after a request, inspect the status before retrying; no automatic mutation
retry. A browser exit before report completion may leave a pending attempt,
which is not accepted. The client cannot record bytes that were never selected
or a request that could not reach the server.

Tests use disposable data and neutral fixtures:
```sh
cd self-hosted
node tests/workspace-client-integration.mjs
CHROMIUM_PATH=/path/to/chromium python tests/workspace-client-browser.py
# Optional independent transport test against a separate live backend checkout:
REQUIRE_LIVE_BACKEND=1 MAKER_TEST_ROOT=/path/to/other/self-hosted node tests/workspace-client-integration.mjs
```

The Chromium test imports, edits and exports a real neutral SIQ with images in
both question and answer through the actual API, compares the retained original
byte-for-byte, and tests independent browser contexts, stale-copy recovery and same-size stored media corruption rejection.
Final app.js integration/tabs, physical NUC, original-engine playback and live
CLI changes are separate acceptance work.
