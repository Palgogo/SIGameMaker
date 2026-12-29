# Changelog

## 2026.12.29.100 — first native release candidate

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

- Reuse an existing image/audio/video step from the same question in its
  answer reveal through CLI. Same media ID and bytes, distinct step settings,
  one exported archive entry, no file upload/download required.

Compatibility remains partial: unsupported SIQ inputs require explicit review;
incomplete drafts are not playable exports. Physical NUC/projector testing
is separate from browser and Linux package CI. This changelog entry targets the first native version. It is not a published release or active package feed until the maintainer creates the reviewed tag, publishes both stable releases and confirms the signing key.
