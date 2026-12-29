# Practical workspace recipes

Replace placeholders with values from the current `list`, `scope`, `inspect` and dry-run. Use `siq-pack workspace --url "$WORKSPACE_URL"` consistently; quote names and paths. These examples describe the currently observed CLI, not a promise that older or newer versions support identical flags.

## Copy one or more themes

```sh
siq-pack workspace --url "$WORKSPACE_URL" copy-theme \
  --from-pack 'id:SOURCE_DRAFT_ID' --from-round 'id:SOURCE_ROUND_ID' \
  --theme 'id:THEME_ID' --to-pack 'id:TARGET_DRAFT_ID' \
  --to-round 'id:TARGET_ROUND_ID' --dry-run --json
```

Inspect `dryRun`, source and target revisions, target round, question and media counts, and pricing policy. Run the same command with `--execute --expect-source-revision SOURCE_REV --expect-target-revision TARGET_REV`; then inspect/scope the destination. Repeat `--theme` for themes from the same source round. For multiple source rounds, use a single revision-pinned `apply` plan only if the schema supports the desired `copyTheme` operations. Copy preserves existing prices, even if the destination round has a different multiplier; tell the user when relevant.

## Answer comment

Obtain the target draft ID, revision and question IDs with `inspect`. For a supported `setQuestion` plan:

```json
{"schema_version":1,"draft_id":"DRAFT_ID","revision":1,"operations":[{"op":"setQuestion","questionId":"QUESTION_ID","fields":{"comment":"Short factual explanation."}}]}
```

Send as a private plan file or `--plan -` on stdin; preview via `workspace apply --dry-run --json`, examine changes, then execute the unchanged plan once. For factual claims, research uncertain details and state uncertainty rather than guessing. Keep the question's existing answer and comments unless their modification is requested.

## Image as part of the revealed answer

For a local file the user selected, use:

```sh
siq-pack workspace --url "$WORKSPACE_URL" media insert DRAFT_ID \
  --revision CURRENT_REV --question-id QUESTION_ID --role answer \
  --file /path/to/image.jpg --caption 'ANSWER' --dry-run --json
```

Check that the file's actual container matches its extension, that the role is `answer`, and that the preview retains existing content. Execute the same command with `--execute`, then inspect: clue step → answer marker → image step with expected caption. Separate executions each increment the revision; re-inspect before subsequent changes. A caption field in saved data is not by itself proof of its appearance in the game.

For many questions using images already in a compatible self-hosted workspace, a single `apply` plan may reuse existing blobs without uploading or transforming them. First inspect the draft: for each question, locate the question image step, join its `mediaId` to the inspected `media` entry, and obtain its exact `__quizBlob` SHA-256, filename and image type. The current compatible backend's read-only `HEAD /api/blob/<sha256>` returns `Content-Length` after verifying the blob; use only the trusted local editor origin and send `X-Quiz-Workspace: 1`. Never read or edit storage files directly. Build one operation per question using the exact hash, size, filename and answer as caption:

```json
{"op":"insertMedia","questionId":"QUESTION_ID","role":"answer","media":{"sha256":"64_LOWERCASE_HEX_DIGEST","bytes":123,"filename":"image.jpg","kind":"image"},"caption":"ANSWER"}
```

This is available only if the installed schema and backend support it. Preview the full plan, verify each target, caption, role, existing reveal and media presence, then execute the unchanged revision-pinned plan and inspect all results. If a question has multiple image steps, an existing custom reveal or missing media, inspect and resolve it individually; do not blindly append or guess. If the read-only metadata endpoint is unavailable, use a user-provided local file and the CLI media command, or explain the limitation.

## Editing in the graphical interface

Use the UI to inspect or preview when useful, without disturbing another session or unsaved edits. Focus is session-specific and does not guarantee a visible change in every tab. Make draft changes through the CLI when requested; do not use UI actions to bypass unsupported CLI operations or concurrency checks. If the requested operation cannot be expressed safely, explain the missing step. A blocked export or outdated browser view is not proof of corruption; report the actual error and avoid repeated writes.
