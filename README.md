# SIGameMaker

[MIT license](LICENSE) [Releases](https://github.com/Palgogo/SIGameMaker/releases) · [Русский](README.ru.md)

**A local, self-hosted editor for SIGame quiz packs (.siq).** Build a game from several packs, edit questions on the game board, preview what players will see, and let an agent help through the Rust CLI. Drafts and media remain on your computer or private server.

![Two open packs, round tabs, editable game board and audience preview](docs/screenshots/workspace-board.png)

[See the complete screenshot gallery](docs/demo.md) · [Watch a live CLI theme copy](docs/screenshots/cli-live-copy.gif)

| Choose your tool | What it does |
| --- | --- |
| **SIGameMaker** (this repo) | Edit, assemble and export packs in a browser |
| [siq-pack CLI](https://github.com/Palgogo/SI/blob/linux/rust/docs/siq-pack-agent.md) | Inspect/validate/compose files offline, or edit the live Maker workspace with an agent |
| [SIGame for Linux](https://github.com/Palgogo/SI/blob/linux/docs/linux/README.md) | Host an offline game with a second display or projector; separate C# game prerelease |

## Quick start on Linux

The first stable native editor release is [v2026.12.29.100](https://github.com/Palgogo/SIGameMaker/releases/tag/v2026.12.29.100). Editor and CLI packages are available for Linux **x86_64** (Arch/Omarchy, Debian 12+, Ubuntu 24.04+). The editor bundles Node.js 24; you don't need to install Node separately.

### Arch / Omarchy

Review the [pinned installer source](https://github.com/Palgogo/SIGameMaker/blob/b6665112e105c88c662d4d5712990bac9962ae7c/packaging/feed/arch-bootstrap.sh), then run the one-time setup and installation:

```bash
bash -c 'f=$(mktemp) && curl -fsSLo "$f" https://raw.githubusercontent.com/Palgogo/SIGameMaker/b6665112e105c88c662d4d5712990bac9962ae7c/packaging/feed/arch-bootstrap.sh && bash "$f" --install; r=$?; rm -f -- "$f"; exit "$r"'
```

The installer verifies the pinned key and repository signature, then performs a **full system update** and installs both packages. Use `--setup` instead of `--install` to register the feed without updating/installing, or `--check` for read-only verification. After setup, update with the normal Omarchy updater (or plain Arch `pacman -Syu`); see [Arch/Omarchy instructions](packaging/feed/README.md#arch--omarchy).

### Debian / Ubuntu

First [verify the production key](packaging/feed/README.md#one-time-client-bootstrap-after-activation), then follow the [signed APT setup](packaging/feed/README.md#debian--ubuntu). See the [installation and rollback instructions](packaging/linux/RELEASE.md) for portable archives and manual packages.

### Open the editor

1. Run as your ordinary user:

   ```bash
   sigamemaker --version
   siq-pack --version
   sigamemaker run
   ```

2. Open [http://127.0.0.1:4180](http://127.0.0.1:4180). In the initial screen, explicitly enable the workspace (the UI currently uses Russian labels, «Включить рабочее пространство»). Start with a new pack or import an existing .siq.

**Important:** native Maker uses port **4180**; the older source/Docker setup uses **4173**. Do not copy native data into a running legacy service. The [data and deployment guide](docs/getting-started.md#your-data-and-private-access) explains backup, activation and private remote access.

## What you can do

- Open multiple independent saved packs; switch between pack and round tabs, then choose a question on the game board.
- Preview a question and its reveal; edit text, images, audio, video, alternative answers, timing, price and host comments.
- Copy themes and rounds across drafts using the CLI; review changes before execution and see them in an open browser workspace.
- Save optional original SIQ bytes and import diagnostics; review incompatible content before accepting an import.
- Recover previous saved workspace revisions. Conflicting edits cannot silently overwrite a newer revision.

The [visual guide](docs/demo.md) shows the real question editor, reveal, narrow-screen layout and import review on a redistributable demonstration pack, plus a recorded live CLI copy. See the [first-pack guide](docs/getting-started.md) for the UI, CLI, export and compatibility limits.

## Edit with an agent

With the native editor running and workspace enabled, start with read-only discovery:

```bash
siq-pack ws --url http://127.0.0.1:4180 list --json
siq-pack ws agent-help --json
siq-pack ws schema --json
```

Use [the CLI workspace guide](https://github.com/Palgogo/SI/blob/linux/rust/docs/siq-pack-workspace.md) to select a local profile, preview a change, and execute only the reviewed revision. Keep both the server and pack content private. The workspace API is not an authentication system.

## More documentation

| Guide | Purpose |
| --- | --- |
| [Getting started](docs/getting-started.md) | Import, edit, export, backup and agent workflow |
| [Native installation and updates](packaging/feed/README.md) | Signed repository for both editor and CLI |
| [Native package policy](packaging/linux/RELEASE.md) | Portable/manual packages, backup, rollback and releases |
| [Self-hosted source/Docker](self-hosted/README.md) | Legacy server, independent workspace activation and development |
| [Workspace API](self-hosted/workspace-live-api.md) | Revision-safe integration |
| [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) | Released functions and open work |

Compatibility is intentionally partial: successful import or archive validation is not proof every game mechanic or media codec plays. Keep the original, resolve diagnostics and test the exported pack in your game before relying on it.

## Credits and repository structure

This independent fork builds on [KarkaPlay/SIGameMaker](https://github.com/KarkaPlay/SIGameMaker), by Sergey Karpushkin. The self-hosted version derives from [upstream revision 87e468b](https://github.com/KarkaPlay/SIGameMaker/tree/87e468bc920826d1f8d48bb828d2c67115e78d08). The original browser application remains in `si-studio/`; native/self-hosted changes are made in `self-hosted/` and are not automatically copied upstream. The original README is [preserved here](README.upstream.md).

SIGame and SIQ format are from [Vladimir Khil's SI project](https://github.com/VladimirKhil/SI). This fork is not an official release of either upstream project.

[MIT license](LICENSE) · [fflate license](self-hosted/web/vendor/fflate.LICENSE)
