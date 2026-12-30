# Linux native editor installation and release policy

This package is the local SIGameMaker workspace, not the SIGame player or the
Rust `siq-pack` CLI. Release archives are x86_64 Linux (glibc), tested on
Debian-family and Arch-family environments; other platforms are not claimed.
Node 24.24.0 is bundled as a pinned official binary under
`lib/sigamemaker/runtime/bin/node`; the official checksum is recorded in
`BUILD.json`. This avoids a distro's older or incompatible Node installation.
Node's license is bundled. No system Node is overwritten. Native package
dependencies provide standard shell tools and glibc/C++ runtime.

## Install / update

For regular signed repository updates, see [first-time Arch/Omarchy and APT setup](../feed/README.md). The production feed is live; follow the documented trust bootstrap before configuring it. The direct package method below is also available for a reviewed release or a precisely pinned preview artifact.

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

The dedicated CD workflow builds on reviewed main/preview branch changes, manual dispatch
(where GitHub exposes the workflow), or a matching release tag. The tag must
be valid and point to the exact checked-out commit. Untagged builds produce
downloadable Actions artifacts only. An explicit, newly created **reviewed stable tag** in the maintainer's repository
enables automatic publication of one new stable GitHub Release after all
package tests. The package gate pins the actual annotated tag object and selected commit.
The release job rechecks both against the remote and confirms that the commit
is in the reviewed main history. Lightweight, moved or reannotated tags are
rejected, even when reannotation keeps the same target commit.
It validates the exact filenames, SHA-256 manifest and provenance; stages
a new draft, verifies uploaded asset digests through GitHub's API, rechecks
tag and version order, then publishes that exact staged release.
It refuses any existing release (including old drafts), newer canonical tags (even unpublished), newer stable versions,
forced tag changes or malformed data. It never edits tags or replaces release
assets. If staging or verification fails, any draft stays unpublished for
owner inspection; fix the issue and use a new reviewed release tag rather
than overwriting artifacts. Workflow uses read-only permission for build/test;
only the tag-only publication job has contents write. Do not tag from a dirty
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

### Maintainer: publish a reviewed stable release

From an authenticated owner checkout, first fetch the integrated default
branch and verify its exact reviewed commit and green CI. Choose a release tag for the actual UTC date and next same-day sequence. The first stable tag is [v2026.12.29.100](https://github.com/Palgogo/SIGameMaker/releases/tag/v2026.12.29.100); do not reuse it, and do not choose a tag from an earlier date. The following is an owner
operation, not an unattended deployment:

```bash
git fetch origin main
# Replace with the exact reviewed main commit, not a floating branch name.
commit=REVIEWED_MAIN_FULL_SHA
test "$(git rev-parse origin/main)" = "$commit" || exit 1
tag=vYYYY.MM.DD.N
test -z "$(git ls-remote --tags origin "refs/tags/$tag")" || exit 1
git tag -a "$tag" "$commit" -m "SIGameMaker $tag"
git push origin "refs/tags/$tag"
gh run list -R Palgogo/SIGameMaker --workflow linux-release.yml --branch "$tag"
# Watch the exact tagged CD run shown above.
gh run watch RUN_ID -R Palgogo/SIGameMaker --exit-status
```

The explicit stable tag is the release intent; after package gates pass, the
tagged job automatically publishes a **stable** release, with no separate
`gh release edit` step. Existing draft releases created by an earlier workflow
are not silently adopted. After publication, inspect its exact tag and assets:

```bash
gh release view "$tag" -R Palgogo/SIGameMaker --json tagName,isDraft,isPrerelease,assets,targetCommitish
out=$(mktemp -d)
gh release download "$tag" -R Palgogo/SIGameMaker -D "$out"
(cd "$out" && sha256sum -c SHA256SUMS)
python3 - "$out/PROVENANCE.json" "$tag" "$commit" <<'PY'
import json, sys
p=json.load(open(sys.argv[1]))
assert p["tag"] == sys.argv[2] and p["source_sha"] == sys.argv[3]
assert p["preview"] is False
print("Exact stable release provenance verified:", p["version"])
PY
```

Do not use a preview or TEST-ONLY artifact as a stable release. Protect stable
tag creation and the default branch's release workflow against unauthorized
changes; enabling GitHub's immutable releases setting is recommended.
The signed package feed is a separate protected promotion after both Maker
and CLI stable releases exist; see [feed activation and signing](../feed/README.md).
APT metadata has a 30-day Valid-Until window: refresh the same approved stable
feed through the protected promotion workflow before expiration, even if neither
package changed. Do not bypass repository expiry or signature checks.
This refresh is a maintainer operation, not a user installation step.
