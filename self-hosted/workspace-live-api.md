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
