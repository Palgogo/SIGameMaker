# Private live workspace API (preview)

This API extends the isolated opt-in workspace described in README. The default editor remains on the legacy API. Preview requires `WORKSPACE_PREVIEW=1`, private same-origin trusted deployment, `X-Quiz-Workspace: 1` on all requests, and explicit revision-checked migration of a **copy** of data. Nothing here automatically activates migration or writes to the original archive. Do not deploy the preview over the working editor.

## Read and focus

- `GET /api/workspace`: schema_version, migrated, drafts (id/name/revision only), context. An uninitialized preview reports legacy_revision and does not migrate. Poll this catalog to locate changed revisions, then fetch exact draft; do not overwrite unsaved user work on conflict.
- `GET /api/workspace/context`: latest active valid focus, raw object or null. `GET /api/workspace/context?session=SESSION`: that session's own focus.
- `PUT /api/workspace/context`: exact object `{"session":"client-instance-id","draftId":"...","roundId":"...","themeId":"...","questionId":"..."}`. IDs may be null for lower missing levels; ancestry validated. A null draftId with all lower IDs null clears **only that session**. Up to 32 most recently active sessions retained. Selection changes do not mutate a draft revision. If a selected entity disappears, that focus is removed in the same commit; context has no clue/answer text. Polling is read-only, no SSE.
- `POST /api/blobs/exists {"hashes":["sha256",...]}` returns `{"exists":[...]}` containing existing regular immutable blobs whose SHA was reverified, de-duplicated in request order; max 512 keys. Ordinary cache misses return 200; corrupt media rejects 409. This endpoint also works in legacy mode. GET/HEAD and explicit PUT dedup similarly verify stored SHA; no overwrite of corrupted bytes. Ordinary draft autosaves verify references exist without rehashing all media.

## Transactions

`POST /api/workspace/drafts/:id/apply`:

```json
{"revision":7,"dryRun":true,"operations":[
 {"op":"setQuestion","questionId":"q","fields":{"answer":"Revised answer","alternatives":["Multiline\nanswer","Other"],"wrong":["Incorrect"]}},
 {"op":"setStep","questionId":"q","stepId":"s","fields":{"value":"Revised clue","duration":5,"wait":true}},
 {"op":"copyTheme","sourceDraftId":"other-draft-id","sourceRevision":3,"themeId":"source-theme","targetRoundId":"target-round"}
]}
```

Omitted dryRun means preview; only explicit false executes atomically. Use 1–128 operations and current target/source revision. IDs refer to stable editor objects, not array positions. Server serializes commits; stale target/source returns 409 and relevant current revision; a failed later operation rejects the whole batch. Successful response is full draft + changes + dryRun. Each field change gives field, beforeExists/before, afterExists/after; copy includes source/target/destination IDs and fresh mapped entity/media IDs and content hashes. Deterministic IDs match dry-run/execute on the same revisions/plan. The source draft, actual blobs, target originalImportId, legacy backup and merge workspace remain unchanged. No move/delete/implicit overwrite.

Supported operations: setPack (packId; name, author, description, difficulty 0–10, language), setRound (roundId; name), setTheme (themeId; name), setQuestion (questionId), setStep (questionId/stepId), setAnswerDuration (questionId/duration), copyQuestion (sourceDraftId/sourceRevision/questionId/targetThemeId), copyTheme (sourceDraftId/sourceRevision/themeId/targetRoundId), copyRound (sourceDraftId/sourceRevision/roundId).

Question fields: type, price, answer, alternatives, wrong, comment, source, cat, correctOption, answerDeviation, pointDeviation, completionMode. Text answer is literal, including newlines; alternatives/wrong can be legacy newline strings or exact arrays of strings. Unchanged legacy projection leaves imported answer boundaries/whitespace unchanged; changed string uses the editor's newline split/trim; use arrays for exact text. Numeric answer is signed 32-bit integer text; answerDeviation nonnegative integer text. Select answers set correctOption, point answers set point on the correct image. Secret cat.price uses minimum/maximum/step; old min/max aliases normalized, duplicate aliases rejected. No-question secret stays distinct; conversion that would discard scenario is rejected, and its ignored timer cannot be edited. Unsupported type conversions, automatic re-pricing, step addition/deletion/reordering, arbitrary metadata or media replacement are not implicit operations.

Step fields: value (text), caption (image), duration 0–35999 seconds, wait (content), placement (compatible type), point normalized x/y and positive ratio (point-target image). Existing caption/timing constraints are enforced. Dormant data and unedited metadata are retained.

## Copy and provenance

Matching round types required for question/theme copies; final rules and interlude fixed prices enforced, conflicting interlude prices rejected. Existing cell prices never change. Whole standard round copies retain effective source pricing defaults and multiplier; question/theme copies disclose (in changes.pricing) that the destination round governs future cells. Package-level logo/extraMedia and settings of the *target* remain unchanged; source subtree media, caption, raw answer arrays, dormant steps and info metadata are preserved, with fresh stable IDs. Imported source package authors and sources are inherited using actual Maker exporter semantics; prior editor source changes remain authoritative. If source has originalImportId, the copied root records source draft/revision/entity and original attempt in private workspaceCopySources; the target's independent originalImportId is not changed. The copied root's authors/sources export in SIQ; private copy IDs are not exported.

## Recovery and export

Existing GET history/revisions and POST restore retain exact revisions/provenance; restore requires explicit dryRun and creates a new revision on execution. `GET /api/workspace/drafts/:id/export?revision=N` requires the exact current revision, checks snapshot media SHA-256 sizes and editor readiness, returns an attachment of actual Maker SIQ bytes. Stale revision rejects 409. It never writes; export is serialized to bound memory and subject to existing 250 MiB archive limit. Invalid pack, missing/corrupt media or another in-progress export return an explicit error. This validates export readiness, not actual game playback or physical NUC behavior.

## Local media insertion and replacement

Optional workspace operations (preview by default):

```json
{"revision":7,"dryRun":true,"operations":[
 {"op":"insertMedia","questionId":"q","role":"question","media":{"sha256":"<lowercase-sha256>","bytes":1234,"filename":"clue.avif","kind":"image"},"duration":2,"caption":"Neutral caption"},
 {"op":"replaceMedia","questionId":"q","stepId":"existing-video-step","role":"answer","media":{"sha256":"<lowercase-sha256>","bytes":5678,"filename":"reveal.webm","kind":"video"}}
]}
```

Media descriptor is exact SHA-256, byte length, safe basename and declared
image/audio/video kind. Max 100 MiB per local file, matching the editor.
Dry-run can preview missing blobs without writing anything; response includes
`mediaUploads` with parsed descriptor/MIME, operation index and `present`.
A missing source is advisory until uploaded and validated. Upload exact bytes
via existing `PUT /api/blob/:sha256`, then execute the same pinned revision
with explicit `dryRun:false`. Existing blobs are verified, not overwritten.
Every execute rechecks byte length, SHA and container signature for referenced
new media, rejects corrupt/missing/mismatched bytes and commits precisely one
target revision. A stale/conflicting apply after upload can leave an immutable,
unreferenced verified blob; it remains available for safe reuse and older
revisions, no automatic garbage collection yet. Do not retry apply blindly.

Insert requires question/answer role and exactly one answer marker, appends
inside role by default; optional `afterStepId` selects position. Answer
insertion explicitly enables custom reveal, but dormant reveal content requires
`restoreDormant:true` to restore it first. Optional duration 0–35999, boolean
wait and image-only caption. In a point question insertion defaults immediately
before the existing point-target image, to preserve its semantics; incompatible
anchor is rejected. Replace requires an existing active same-kind media step,
retains its step ID, timing, placement and caption; optional role verifies
location. Text/answer marker replacement and point-target image replacement
are rejected rather than silently erasing content or coordinates. Prior
media descriptors remain in history and shared storage; undo restores old
references. No URL fetch, media execution, transcoding or codec conversion.

The declared container mapping follows common SIQ importer/media types:
PNG, JPEG, WebP, GIF, AVIF, BMP, ICO, TIFF, HEIC/HEIF (image);
MP3, WAV/WAVE, OGG/OGA/Opus, FLAC, AAC, M4A/MP4, WebM/WEBA, AIFF/AIF,
WMA (audio); MP4/M4V/MOV, WebM, MKV, AVI, OGV/OGG, MPEG/MPG,
TS/MTS/M2TS, WMV (video). Unknown/active SVG and mismatched headers reject.
Ambiguous extensions require declared kind. The importer uses the same canonical
MIME for known extensions (including AVIF and Opus), but existing opaque
unknown imported media are not converted. Signature checks are not complete
codec validation. Exact bytes can be stored/exported even if a particular
browser or installed game cannot decode the codec/profile (AV1/10-bit,
uncommon formats, etc.).

Neutral regression: `node tests/workspace-media-integration.mjs` (FFmpeg
with libaom-av1, libopus, libx264 and libvpx-vp9); actual PNG/AVIF, WAV/Opus
and MP4/WebM in both scenario roles, hash-exact export, atomic replace,
invalid/stale paths, undo and restart. No private pack or protected recording.

### Empty round lifecycle
`createRound` takes `name` (nonblank 1–150 characters) and `type`
(`standard`, `interlude`, or `final`). The new round has no topics/questions.
It uses editor price defaults; a normal/interlude round is inserted before
any final. A second final is rejected. Preview and commit produce the same ID
at the same revision. An empty round is intentionally not a playable SIQ:
add a theme and question(s) before export.
`setRound` with `fields.name` renames an existing round.
`deleteRound` takes `roundId` and reports the removed name, type, position,
theme/question counts, unique referenced media IDs and blob hashes, and count
of media IDs unreferenced after deletion. No content-addressed blobs or media
index entries are deleted; prior revisions remain restorable. The last round
may be removed as an incomplete draft, just like the editor. All operations
use the usual pinned draft revision; omitted dryRun means preview.

### Visible answer explanation

`insertRevealText` creates a screen text step after the answer marker, enabling custom reveal when needed. It never changes `right` answers or the host-only `showmanComments`. Example: `{"op":"insertRevealText","questionId":"q","value":"Visible explanation","duration":5,"afterStepId":"answer-marker"}`. Optional `duration` (0–35999), `wait` (boolean), `afterStepId` (answer marker or active subsequent step) and `restoreDormant` (explicit true to restore dormant content). Without anchor append at end; dormant reveal is rejected unless explicitly restored. Existing reveal text can be revised with `setStep`.

### Reuse an existing media reference
`reuseMedia` takes `questionId`, `fromStepId` (an active image/audio/video
step in that same question) and destination `role` (`question` or `answer`).
Optional `afterStepId`, `restoreDormant`, `duration`, `wait` and image
`caption` have the same insertion rules as `insertMedia`. Defaults are
a new step with duration 0, wait true and no new caption; source settings
remain unchanged. The new step has a fresh deterministic ID but exactly the
same media ID, basename, kind and existing immutable blob hash. No local
file, upload, download, or new media-index entry is needed. A shared
archive path is emitted once in the SIQ ZIP and optional manifest, referenced
by both scenario roles. Existing imported container bytes are not reinterpreted.
The server verifies the stored blob SHA before both preview and execution;
missing/corrupt blobs fail closed. `mediaReuses` reports the verified source;
reuses never appear in `mediaUploads`. Pinned revisions and retained history
apply normally. Cross-question/cross-draft references are not accepted here.
