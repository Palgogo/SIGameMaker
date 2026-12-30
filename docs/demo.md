# SIGameMaker workspace: visual tour

[Back to the project](../README.md) · [Install SIGameMaker and siq-pack](../packaging/feed/README.md) · [CLI reference](https://github.com/Palgogo/SI/blob/linux/rust/docs/siq-pack-workspace.md)

These are captures of the running self-hosted application, using two newly authored demo packs. The interface is currently in Russian; the example questions are in English. No screenshots were fabricated, and no private quiz archive or third-party media was used.

## Build a game from multiple packs

Keep the original archive and your working quiz open in separate tabs. Select a round, then a theme/price cell. The editing controls and spectator preview are available in the same workspace.

![Two independent pack tabs, two round tabs, a three-theme board, a question editor and its spectator preview](screenshots/workspace-board.png)

## Preview the actual question and reveal

The next arrow below the spectator preview moves to the image step. The accepted answer is separate from the spectator screen. The illustrated planet is original demo artwork, not a photograph.

![Image step selected in the spectator preview; the question and its illustration remain editable](screenshots/workspace-question.png)

Select **Ответ** (Answer) to see the authored reveal independently of the question. The correct answer and the visible explanation need not be identical.

![Spectator preview in answer mode displays the explanation for Saturn](screenshots/workspace-answer.png)

## Narrow-screen layout

The same workspace at a 390-pixel viewport: controls, tabs and board stack above the spectator preview and editor. This is a responsive browser capture, not a physical phone or buzzer test; long theme labels wrap at narrow widths.

<img src="screenshots/workspace-mobile.png" width="390" alt="The pack tabs, horizontally arranged round tabs, board and spectator preview at 390 pixels wide">

## Edit with an agent while the browser is open

The following animation contains three real browser captures with an explanatory command footer: before, command invocation, and the result. The demo profile targets **Weekend Quiz / Warm-up**. The CLI copies **World landmarks** from **Question Archive / Discovery** in one committed operation. The browser receives the new revision without reload, and the source draft remains unchanged.

![Live CLI theme copy: the World landmarks row appears in the open Weekend Quiz board without navigation](screenshots/cli-live-copy.gif)

The command assumes both packs already exist in your workspace and that your local profile was explicitly selected. For the native default port, set it up like this (use the actual trusted address for a Docker or remote-private deployment):

```bash
siq-pack ws --url http://127.0.0.1:4180 --profile demo p set \
  --pack 'Weekend Quiz' --round 'Warm-up'

# Review the dry-run first; it does not change the workspace.
siq-pack ws --profile demo copy-theme \
  --from-pack 'Question Archive' --from-round 'Discovery' \
  --theme 'World landmarks'

# Add --execute only when ready to apply the copy.
siq-pack ws --profile demo copy-theme \
  --from-pack 'Question Archive' --from-round 'Discovery' \
  --theme 'World landmarks' --execute
```

In the automated capture, the disposable workspace uses a dynamically allocated loopback port and an isolated CLI profile directory. It verifies the command's successful JSON result, a single target revision increment, unchanged source revision, and the new theme visible without browser navigation.

## Import diagnostics

A deliberately invalid test archive demonstrates the error dialog and downloadable import report. The existing drafts remain present; the import cannot silently overwrite the current pack.

![Import problems dialog explains the corrupt ZIP and offers an import report download](screenshots/import-review.png)

## Reproduce the captures

The captures were taken with Maker source commit [`5082b109`](https://github.com/Palgogo/SIGameMaker/commit/5082b109199531f0c1773c3cec59242655ffc235), Node.js 24.24.0, Chromium 158, and the checksum-verified [`siq-pack` 2026.12.29.100](https://github.com/Palgogo/SI/releases/tag/siq-pack-v2026.12.29.100) binary. Desktop images are 1440×900, narrow view is 390×844, and the captioned GIF is 1152×832. Browser/font versions can change typography slightly. The assets total under 2 MB.

On Linux, use a checkout with Node.js 24, Python 3, Chromium (install through Playwright or specify an existing binary), Pillow, DejaVu Sans fonts and a compatible `siq-pack` executable:

```bash
python3 -m venv .venv-demo
. .venv-demo/bin/activate
pip install playwright pillow
python -m playwright install chromium
python docs/capture-demo.py --cli "$(command -v siq-pack)"
```

Alternatively, set `CHROMIUM_PATH=/path/to/chromium` to use an installed Chromium. `--output /path/to/empty-directory` keeps generated files outside the checkout for experimentation. The script constructs the demo packs, launches a fresh loopback server and uses temporary storage and profiles; it never connects to or modifies your regular workspace. It stops the server and deletes its disposable data on exit. The illustration, question text and capture steps are all in [capture-demo.py](capture-demo.py).

These captures check the editor, not full SIGame gameplay or every possible SIQ/media codec. Export and test your own game in the intended host before an event.
