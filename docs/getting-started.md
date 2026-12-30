# Your first pack with SIGameMaker

[Home](../README.md) · [Русский обзор](../README.ru.md) · [Linux install](../packaging/feed/README.md) · [Visual walkthrough](demo.md)

## 1. Start a private workspace

Install the native editor and optional CLI from the [signed package repository](../packaging/feed/README.md), or use the verified portable assets. As an ordinary user:

```bash
sigamemaker --version
sigamemaker run
```

Open [http://127.0.0.1:4180](http://127.0.0.1:4180). The current UI is in Russian; on a fresh isolated workspace click **Включить рабочее пространство** ("Enable workspace"). Confirm only on this new or backed-up instance. Legacy state remains read-only after migration. Installing/running the native package does not migrate your old Docker or source data.

The editor home has **Создать новый пак** ("Create pack"), **Открыть .siq** ("Open .siq") and **Мои паки** ("My packs"). Start a new pack or import a small .siq you are authorized to use. For an import:

- Check **Сохранять исходный .siq и отчёт импорта** if you want to retain the original archive and import report on your server.
- Review warnings, missing media and unsupported items; do not approve discarding content you need.
- Keep the original file outside the editor until the export is checked in the game.

## 2. Edit and assemble

- The upper tab row selects an open pack. Closing a tab only hides it; the **Паки** library reopens it.
- The second row selects a round. Click a price cell to edit its question and accepted answer. Use the audience-preview controls to check the question and the reveal separately.
- Use the inline fields and question settings for media, price, timing, accepted alternatives and host-only comments. Play audio/video manually.
- Import another pack using **＋ .siq** in the pack tab row. Each pack saves independently. The [workspace CLI](https://github.com/Palgogo/SI/blob/linux/rust/docs/siq-pack-workspace.md) can copy questions, themes and rounds between these drafts, preserving media and credits. The legacy single-draft editor has a separate two-pack merge view.

Wait for the saved indicator before switching devices. If a browser and an agent edit the same revision simultaneously, a conflict is reported instead of overwriting newer edits. Keep the offered separate local copy if needed; inspect both before continuing.

## 3. Let an agent help while you watch

Use the installed `siq-pack` (check `command -v siq-pack` if an old local binary shadows it). The native workspace listens on **4180**; the legacy CLI fallback is **4173**, so choose the origin explicitly:

```bash
siq-pack ws --url http://127.0.0.1:4180 list --json
siq-pack ws agent-help --json
siq-pack ws schema --json
```

Read-only discovery and machine-readable help are available before any edit. If list returns `migrated:false`, enable the workspace in the browser first. In a separate shell, make a profile by choosing existing names from the returned catalog and scope. This example assumes a uniquely named pack `My game`, round `Round 1`, theme `History` and question worth 100; replace those names and price with your actual selection:

```bash
siq-pack ws --profile first-pack --url http://127.0.0.1:4180 p set --pack 'My game' --round 'Round 1'
export SIQ_WORKSPACE_PROFILE=first-pack
siq-pack ws scope --round 'Round 1' --theme 'History' --questions --json
siq-pack ws p set --theme 'History' --question price:100
siq-pack ws p show
```

For example, to preview changing the accepted answer (not a custom spectator reveal):

```bash
siq-pack ws q edit --answer 'New answer' --json
```

Only after reviewing the result and replacing `REVISION_FROM_PREVIEW` with its exact `previousRevision`, execute that pinned change:

```bash
siq-pack ws q edit --answer 'New answer' --revision REVISION_FROM_PREVIEW --execute --json
siq-pack ws p show
```

The change appears in the open browser when it refreshes the same saved workspace; an unsaved browser edit is protected. A timeout or conflict requires re-inspecting state, not blindly replaying the command. To leave this shell's selected profile, run `unset SIQ_WORKSPACE_PROFILE` (it does not delete the pack).

Full recipes: [copy a theme, media upload/reuse, round management and history](https://github.com/Palgogo/SI/blob/linux/rust/docs/siq-pack-workspace.md). The repo ships an [agent-oriented SIQ editing skill](../.agents/skills/siq-pack-editor/SKILL.md) as a workflow reference. Agents should read help from the **installed** version and use explicit dry-run and revision checks, not edit server storage or guess IDs.

## 4. Export and rehearse

Click **Экспорт .siq** and save a new filename (keep the original). Empty rounds or incomplete packages can be useful drafts but are not playable exports. If you have the CLI, validate the exported file locally:

```bash
siq-pack validate ./my-game.siq --json
siq-pack inspect ./my-game.siq --json
```

These check the archive/model and references, not browser or game codec support. Open the pack in a compatible game host and check question, reveal, timing and audible media playback. The separate [SIGame Linux host](https://github.com/Palgogo/SI/blob/linux/docs/linux/README.md) has its own game prerelease, install and projector instructions.

## Your data and private access

| Mode | Default origin | Storage |
| --- | --- | --- |
| Native `sigamemaker run` | `http://127.0.0.1:4180` | `${XDG_STATE_HOME:-$HOME/.local/state}/sigamemaker/4180` |
| Legacy source/Docker | `http://127.0.0.1:4173` | `self-hosted/data/` (or configured data location) |

Stop **the relevant editor** before copying/backing up data and preserve the entire directory: drafts, history, blobs, optional originals and reports. The native launcher uses a marked independent directory and refuses unknown directories. See [native backup/copy-data/rollback](../packaging/linux/RELEASE.md). Do not point two services at one data directory.

For a private server, use an existing authenticated private connection, e.g. an SSH loopback tunnel on the laptop:

```bash
ssh -N -L 4180:127.0.0.1:4180 user@server
```

Substitute your actual server, keep the terminal running, and open the laptop's loopback URL. See [source/Docker private-access instructions](../self-hosted/README.md#доступ-с-ноутбука) for the legacy port. The workspace API has no built-in login; the required header is **not authentication**. Do not expose it directly on the public Internet. HTTPS alone does not grant authorization.

For source/Docker development, see [self-hosted README](../self-hosted/README.md). For version-specific compatibility limits see [official SIQ v5 roundtrip notes](../self-hosted/README.md#проверка-совместимости-siq-v5) and [CLI preservation limits](https://github.com/Palgogo/SI/blob/linux/rust/docs/siq-pack-agent.md#preservation-and-limits).
