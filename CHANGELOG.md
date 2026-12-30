# Changelog

## Unreleased

- Workspace API: create empty themes and ordinary text or single-choice questions; replace a full ordered choice list and correct label atomically. Deterministic preview IDs, revision validation, preserved media/scenario, and SIQ 5 browser round-trip tests.

## 2026.12.30.100 — release candidate

Candidate for the next native release; it is **not published** until the reviewed immutable tag and GitHub release exist. Availability through the signed feed requires separate protected promotion.

- Migrate CI actions to pinned Node.js 24 runtime and retain the bundled Node 24.24.0 version ([#20](https://github.com/Palgogo/SIGameMaker/pull/20)).
- Document the live signed repository and add its verified one-command Arch/Omarchy trust bootstrap (check/setup/install modes) ([#21](https://github.com/Palgogo/SIGameMaker/pull/21)).
- Capture actual workspace UI screenshots and the live CLI theme-copy demonstration with newly authored demo packs ([#22](https://github.com/Palgogo/SIGameMaker/pull/22)).
- Add English/Russian onboarding, first-pack guide and current workspace roadmap. Align native port 4180, legacy port 4173 and CLI discovery instructions ([#23](https://github.com/Palgogo/SIGameMaker/pull/23)).

## 2026.12.29.100 — first stable native release

[Published release](https://github.com/Palgogo/SIGameMaker/releases/tag/v2026.12.29.100) (2026-12-29); companion [siq-pack release](https://github.com/Palgogo/SI/releases/tag/siq-pack-v2026.12.29.100).

- Multi-pack drafts, persistent independent revisions and undo/history, explicit
  migration from the old single-draft store. Retain original archive bytes and
  import reports on explicit opt-in.
- Board-first live editor with pack/round tabs, audience preview, and
  revision-pinned agent editing of questions, answers, and cross-pack copies.
- Cached clean tabs by revision to avoid re-downloading unchanged media; verify
  original and media SHA-256 at read/export boundaries.
- Media insertion/replacement in question and answer scenarios via CLI,
  including AVIF, Opus, MP4 and other supported containers, without transcoding.
  Installed browser codec support varies.
- CLI creates empty standard/interlude/final rounds, renames, selects, and
  deletes by stable identifier with preview, explicit execution and undo.
- Signed static APT/pacman feed and protected Pages promotion workflow; production activation and signing fingerprint are separate maintainer steps.
- Visible answer explanations and reuse of existing question media in answer reveal without transferring bytes.
- Separate Linux packaging workflow: portable archive, Debian package, Arch
  package with pinned bundled Node.js, build metadata and checksums. No
  automatic public exposure, migration or user service activation.

Compatibility remains partial: unsupported SIQ inputs require explicit review;
incomplete drafts are not playable exports. Physical NUC/projector testing
is separate from browser and Linux package CI. The [signed feed](packaging/feed/README.md) was activated and verified on 2026-12-29; future promotion remains a separate protected maintainer step.
