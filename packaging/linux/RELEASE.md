# Linux native editor preview and release policy

This package is the local SIGameMaker workspace, not the SIGame player or the
Rust `siq-pack` CLI. Release archives are x86_64 Linux (glibc), tested on
Debian-family and Arch-family environments; other platforms are not claimed.
Node 24.24.0 is bundled as a pinned official binary under
`lib/sigamemaker/runtime/bin/node`; the official checksum is recorded in
`BUILD.json`. This avoids a distro's older or incompatible Node installation.
Node's license is bundled. No system Node is overwritten. Native package
dependencies provide standard shell tools and glibc/C++ runtime.

## Install / update

Download the reviewed release or CD artifact and verify `sha256sum -c SHA256SUMS`
in its directory. Inspect `PROVENANCE.json` for the expected source commit
and runtime. In Debian/Ubuntu, install the exact package using
`sudo apt install ./sigamemaker_<version>_amd64.deb` (APT resolves dependencies).
On Arch/Omarchy use `sudo pacman -U ./sigamemaker-<version>-x86_64.pkg.tar.zst`.
These are local packages, not configured third-party package repositories.
The portable tar archive is an alternative: extract into a user-owned directory,
then run its `bin/sigamemaker`. Do not extract blindly over an existing directory.

```sh
sigamemaker --version
sigamemaker --build-info
sigamemaker run
```

Open http://127.0.0.1:4180. Only loopback is bound, the default port 4180
is deliberately distinct from the original 4173 service. For remote access
use an existing private SSH tunnel or Tailscale setup, not a public reverse
proxy. The workspace API requires explicit migration/activation in the browser;
neither the package install nor the launcher migrates old data.

Native state is `${XDG_STATE_HOME:-$HOME/.local/state}/sigamemaker/4180`.
Set `SIGAMEMAKER_PORT` and/or canonical absolute `SIGAMEMAKER_DATA_DIR`
to use another independent directory. Run as the ordinary user, not root.
Launch creates a fresh marked data directory if absent; an existing unknown
directory is rejected. Two native processes cannot share one marked directory.
Never use a directory managed by a live legacy service or preview.

To copy an old, **stopped** preview or consistent offline snapshot into a NEW
native directory, first stop that preview (not the production service), back
it up, then:

```sh
sigamemaker copy-data /absolute/offline/snapshot --confirm-stopped
sigamemaker run
```

The source is untouched; the destination replaces only the old launcher marker
and transient lock with native ownership markers, so the old preview launcher
cannot adopt the new copy. Copy refuses an existing destination, symlinks,
nonregular files, or a changing source. Inspect the editor and export a test
pack. Existing migrated snapshots retain their contents; a legacy snapshot
still requires explicit activation.

Optional **native package** user service (not activated on install):

```sh
systemctl --user daemon-reload
systemctl --user start sigamemaker
systemctl --user status sigamemaker
# Optional start with your login:
systemctl --user enable sigamemaker
```

Stop the foreground process or user unit before upgrading and take a backup
of the dedicated state. Install the newer reviewed package; check version and
resume the workspace. Rollback installs the previous reviewed package
(`apt install --allow-downgrades ./older.deb` or `pacman -U ./older.pkg.tar.zst`)
and restores a compatible offline data backup if the storage schema changed.
A same-schema upgrade/rollback is tested. System package removal
(`sudo apt remove sigamemaker` or `sudo pacman -R sigamemaker`) removes
program files only. Stop/disable the user service explicitly first.
The package never removes home-directory drafts, history, or originals;
manual data deletion is intentionally not part of uninstall.

## CalVer, artifacts, and approval

Display/build identity: `YYYY.MM.DD+g<7 lowercase hex source SHA>`.
Official release tag: `vYYYY.MM.DD.N`, where N is a positive, unpadded,
monotonically increasing same-day iteration. Increment N for each release on
that day; never reuse a tag or overwrite existing release artifacts. A change
to source requires a new release. Debian version is
`YYYY.MM.DD.N+g<sha>-1`, Arch version is `YYYY.MM.DD.N.g<sha>-1`.
Sequence precedes SHA, so same-day ordering is deterministic. Use a newer
date or higher sequence for an upgrade, not lexicographic SHA comparison.
Preview CD dispatch uses commit UTC date and either the explicit sequence
or the GitHub workflow run number; previews are not publication and may have
higher sequences than actual release tags. Switch between preview and stable
via deliberate version selection, not automatic downgrade.

The dedicated CD workflow builds on its preview branch, manual dispatch
(where GitHub exposes the workflow), or a matching release tag. The tag must
be valid and point to the exact checked-out commit. Untagged builds produce
downloadable Actions artifacts only. A matching **reviewed tag** may create
a new **draft** GitHub Release with checksummed files after all package tests;
it never publishes it automatically, edits tags, or overwrites a release.
Maintainer explicitly checks the release, verifies provenance and publishes
from GitHub UI. Workflow uses read-only permission for build/test; only
the tag-only draft-release job has contents write. Do not tag from a dirty
checkout. No deployment, service activation, or changes to the NUC occur
from this workflow.

Build from a committed tree using a pinned Node archive (cached or downloaded
with SHA-256 verification), Python 3, GNU tar/gzip, dpkg-deb, zstd:
```sh
python3 packaging/linux/build.py --sequence 1 --output /tmp/maker-out --cache /tmp/node-cache
(cd /tmp/maker-out && sha256sum -c SHA256SUMS)
```
The builder reads tracked source from the requested git commit, not the working
tree. Archives normalize file order, modes, owner and source commit timestamp.
CI compares repeat-build hashes in the same pinned runtime environment.
Compiler/toolchain/container or compressor changes can affect binary archive
bytes; use the recorded manifest rather than promising cross-tool reproducibility.

Before creating a release tag, replace the relevant Unreleased heading in
`CHANGELOG.md` with that date and sequence, add links to reviewed PRs, and keep
older entries. Never label an unreviewed Preview artifact as a shipped release.
