# Palgogo signed native Linux package repository

One static project site for both independently versioned native packages:
`sigamemaker` (editor) and `siq-pack` (Rust CLI). GitHub Releases retain complete release history and portable archives; this feed offers signed native packages for regular APT and pacman updates. Initial platform: x86_64 Debian 12/Ubuntu 24.04 and Arch/Omarchy. No ARM, macOS or Windows certification yet. GitHub Packages' supported registries do not include APT or pacman ([GitHub Packages](https://docs.github.com/en/packages/learn-github-packages/introduction-to-github-packages)); a signed static repository on the existing public Maker project's GitHub Pages works without a custom daemon/domain.

**Activation status:** production feed is live at `https://packages.palgogo.com/palgogo` as of 2026-12-29. Initial [production workflow run](https://github.com/Palgogo/SIGameMaker/actions/runs/52593682608) completed; the live feed-state signature, APT Release signature and index hash, Arch database and package signatures, and SHA-256 of all four native packages were independently checked over HTTPS. CI test keys or preview artifacts are never trusted for production.

**Dedicated package host:** `https://packages.palgogo.com` is the independent HTTPS host. Do not change the existing blog or weaken HTTPS. Confirm the full primary fingerprint before trusting this repository.

## One-time client bootstrap after activation

Obtain the **full signing primary fingerprint independently from the maintainer**
(for example a verified owner message or separately authenticated documentation).
Never trust a fingerprint simply because it is served alongside a key; an attacker
controlling the site could replace both. Confirm the exact project URL.

Production primary fingerprint (confirmed by the protected production workflow on 2026-12-29):

```text
FAE0D6E21DF14D8CE45320F166382279DC48AEA8
```

Compare this fingerprint with the maintainer's independently authenticated value before configuring clients. The following commands
fail closed if the fingerprint is missing, different, or more than one key is
served. Run the subsequent installation section in the same terminal.

```bash
url='https://packages.palgogo.com/palgogo'
work=$(mktemp -d)
key="$work/palgogo-feed.asc"
read -r -p 'Independently confirmed 40-character primary fingerprint: ' expected
expected=${expected^^}
palgogo_verified=0
if [[ "$expected" =~ ^[0-9A-F]{40}$ ]] &&
   curl --proto '=https' --tlsv1.2 -fsSLo "$key" "$url/key.asc" &&
   actual=$(gpg --batch --show-keys --with-colons "$key" |
     awk -F: '$1=="pub"{primary=1;next} $1=="fpr"&&primary{print toupper($10);primary=0}') &&
   [[ "$actual" == "$expected" ]]; then
  palgogo_verified=1
  gpg --show-keys --with-fingerprint "$key"
else
  echo 'Missing or mismatched fingerprint; STOP. Do not configure clients.'
fi
```

Do not copy the disposable fingerprint from a CI log. If the key changes,
stop and confirm a reviewed rotation with the maintainer.

### Debian / Ubuntu

Install the independently verified public key as a dedicated scoped keyring, then set a Deb822 source. If an existing `palgogo.sources` or keyring file belongs to a different source, stop and inspect before replacing it. Do not use global `apt-key`, `trusted=yes`, or insecure update flags.

```bash
(
set -e
test "${palgogo_verified:-0}" = 1
sudo install -d -m 755 /etc/apt/keyrings
sudo install -m 644 "$key" /etc/apt/keyrings/palgogo.asc
sudo tee /etc/apt/sources.list.d/palgogo.sources >/dev/null <<'SOURCES'
Types: deb
URIs: https://packages.palgogo.com/palgogo/apt
Suites: stable
Components: main
Architectures: amd64
Signed-By: /etc/apt/keyrings/palgogo.asc
SOURCES
sudo apt update
sudo apt install sigamemaker siq-pack
)
```

Subsequent ordinary `sudo apt update && sudo apt upgrade` sees promoted versions. APT's unattended-upgrades service is separate; don't assume arbitrary new origins are auto-approved for background unattended installation. APT verifies signed Release metadata and package digests ([apt-secure](https://manpages.debian.org/trixie/apt/apt-secure.8.en.html)).

### Arch / Omarchy

**Quick start (one-time, no manual fingerprint entry).** The bootstrap script
is distributed via the project's GitHub source repository, not the package
host. It pins the documented maintainer primary fingerprint, verifies the
downloaded public key and signed database before invoking sudo, then registers
only the Palgogo repository with required trusted signatures. Existing
conflicting configuration is refused, not overwritten. Review the
[bootstrap source](arch-bootstrap.sh) first.

From a trusted checkout:

```bash
bash packaging/feed/arch-bootstrap.sh --install
```

This explicitly runs the normal full system update on Omarchy (or plain Arch)
and installs both packages. Use `--setup` to configure the repository without
updating or installing, or `--check` to verify the public key and database
without changing the system. Subsequently use the native Omarchy interface:

```bash
omarchy pkg add sigamemaker siq-pack
omarchy update
```

If an Omarchy channel change replaces pacman.conf, rerun `--setup` to restore
the single include, then run the normal update. Do not fetch a bootstrap script
from the same host as the package key or bypass signature checks.

#### Manual setup (alternative)

After independently comparing the **entire** primary fingerprint, import and locally certify only that key; pacman trust is system keyring-wide, so do not import a key from an unverified source. Use the exact independently checked `$expected` from the preceding section, not just a short ID. If an existing `palgogo.conf` belongs to a different source, stop and inspect it instead of overwriting it.

```bash
(
set -e
test "${palgogo_verified:-0}" = 1
sudo pacman-key --add "$key"
sudo pacman-key --lsign-key "$expected"
sudo tee /etc/pacman.d/palgogo.conf >/dev/null <<'CONF'
[palgogo]
SigLevel = Required DatabaseRequired TrustedOnly
Server = https://packages.palgogo.com/palgogo/arch/$arch
CONF
# Add this one Include after the standard distro repositories if absent.
pacman-conf --repo-list | grep -Fxq palgogo || \
  printf '\nInclude = /etc/pacman.d/palgogo.conf\n' | sudo tee -a /etc/pacman.conf
test "$(pacman-conf --repo palgogo Server)" = 'https://packages.palgogo.com/palgogo/arch/x86_64'
)
```

Update the full system before installing. Choose **one**, depending on distro:

```bash
# Plain Arch only
sudo pacman -Syu
```

```bash
# Omarchy only (or choose Update > Omarchy in its menu)
omarchy update
```

After a successful system update and checking the repository is still registered:

```bash
pacman-conf --repo-list | grep -Fx palgogo &&
  test "$(pacman-conf --repo palgogo Server)" = 'https://packages.palgogo.com/palgogo/arch/x86_64' &&
  sudo pacman -S palgogo/sigamemaker palgogo/siq-pack
```

Normal `sudo pacman -Syu` on plain Arch or `omarchy update` on Omarchy then upgrades promoted versions. Prefer [Omarchy’s normal update](https://learn.omacom.io/books/2/pages/68), which runs required configuration migrations; never bypass the update guard. Keep distro repository order and never perform a partial upgrade (`pacman -Sy` alone). Database and package signatures are both required ([pacman.conf](https://man.archlinux.org/man/pacman.conf.5.en), [repo-add](https://man.archlinux.org/man/repo-add.8)). Omarchy channel changes/refresh can replace `/etc/pacman.conf` wholesale ([upstream update process](https://github.com/omacom/omarchy/blob/quattro/docs/update-process.md)); keep the separate include file and recheck the Include after switching channels/refresh. The idempotent check above restores only that line when absent. We don't patch Omarchy, install a hook, or alter the owner's Linux setup.

### See available and installed versions

```bash
# Arch / Omarchy: current signed repository index and installed package versions
pacman -Sl palgogo
pacman -Si palgogo/sigamemaker
pacman -Si palgogo/siq-pack
pacman -Q sigamemaker siq-pack
pacman -Qu
# Debian / Ubuntu equivalents (after apt update)
apt-cache policy sigamemaker siq-pack
apt list --all-versions sigamemaker siq-pack
dpkg-query -W sigamemaker siq-pack
# Actual executable version; detects the old ~/.local/bin shadowing native CLI.
command -v siq-pack
/usr/bin/siq-pack --version
/usr/bin/sigamemaker --version
```

Arch advertises only the latest promoted package in its database; older exact
versions and portable archives are on [Maker Releases](https://github.com/Palgogo/SIGameMaker/releases)
and [CLI Releases](https://github.com/Palgogo/SI/releases). Debian may advertise
the latest plus one retained version. Never infer freshness solely from the
short SHA: compare the full native package version, including same-day sequence.

### Update and rollback safely

Before upgrading, stop the running Maker user service/foreground process and back up native state (see [native package notes](../linux/RELEASE.md)); install/upgrade never migrates or deletes home-directory state or CLI profiles. Restart and check the new version. Package manager source removal/key removal should be an explicit user decision; uninstall doesn't delete user packs. Rollback uses an older reviewed release package and compatible data backup, not
automatic downgrade or weakened trust.

```bash
# Stop only the native editor (or stop its foreground process separately).
systemctl --user stop sigamemaker
# Back up the stopped native user state; substitute your configured data path.
data="${SIGAMEMAKER_DATA_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/sigamemaker/4180}"
backup=$(mktemp --suffix=.tar.gz "$HOME/sigamemaker-state-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
(umask 077; tar -czf "$backup" -C "$(dirname "$data")" "$(basename "$data")")
printf 'Backup: %s\n' "$backup"
```

Use the regular update for your distro (plain Arch `sudo pacman -Syu`,
Omarchy `omarchy update`, Debian/Ubuntu `sudo apt update && sudo apt upgrade`).
After successful update, start only your usual editor entry point:

```bash
# If you use the user service; otherwise run sigamemaker run
systemctl --user start sigamemaker
```

To roll back, download the **specific previous version** from the appropriate
trusted GitHub Release, verify its published checksum/provenance, then use
`sudo pacman -U ./older.pkg.tar.zst` or
`sudo apt install --allow-downgrades ./older.deb` (see
[package policy](../linux/RELEASE.md)). If APT still advertises the exact older
version, it may also be installed with `sudo apt install --allow-downgrades
sigamemaker=FULL_VERSION`. Use a compatible stopped data backup if schema
changed; never overwrite the only current data copy. If local package
signature policy rejects a historical Arch release asset, do not disable its
signature requirement; use a trusted retained signed copy or ask the maintainer.


## Maintainer: one approval, automated stable promotion

### Existing feed: migrate once to single approval

After this workflow change is reviewed, merged and its ordinary CI is green,
finish any already running release/promotion first. In
[the repository environments](https://github.com/Palgogo/SIGameMaker/settings/environments):

1. Leave `package-feed-production` unchanged: required owner reviewer, only
   `main`, existing signing secret/subkey and fingerprint.
2. Open **github-pages** and remove **only** its required reviewer rule.
   Keep the custom branch policy restricted to **main**, the existing Pages
   source, dedicated hostname and enforced HTTPS. Do not remove the signing
   approval or add any deployment branches, credentials or bypass.
3. On the trusted owner checkout, update the reviewed main branch and run:

   ```bash
   bash packaging/feed/owner-activate-feed.sh enable-auto
   ```

   The helper checks Pages, both main-only environments, the signing
   reviewer, and that the one-time `PACKAGE_FEED_ALLOW_INITIAL` flag is absent;
   it then sets the repository variable `PACKAGE_FEED_AUTO_ENABLED=1`. It
   does not dispatch, sign, publish, or modify any environment policy.
   Remove the variable via repository Actions variables to pause hourly
   discovery; an already running approved promotion is not cancelled.

### Routine releases

The workflow reconciles the two public GitHub release streams hourly, using
only its ordinary read-only GitHub token. The opt-in repository variable above
is required for schedules; merging this workflow alone never starts a
production promotion. It selects the highest canonical stable published tag
in each stream independently (drafts, prereleases and unrelated tags are
ignored). It skips signing and expensive native tests when both streams are
unchanged and the existing signed APT metadata has more than seven days of
validity. An update to only one stream is enough to promote both streams'
current versions.

A changed release or approaching expiry produces the exact plan in the
workflow summary (tags, commits, release/asset IDs and digests, prior signed
state and APT Release digests). After the signed native-feed tests pass,
approve **prepare-promotion** once. The signing job revalidates the plan
against the original source and previous signed state; a changed plan fails
closed and requires fresh review. The main-only Pages job rechecks the same
plan, deploys the complete signed snapshot, then a public-key-only job verifies
the deployed state, APT and Arch signatures/indices and actual native package
checksums over the fixed HTTPS URL. No client trust changes are required.

For an immediate check, select **Run workflow** on
[Signed apt and pacman package feed](https://github.com/Palgogo/SIGameMaker/actions/workflows/signed-package-feed.yml),
branch `main`, `publish=true`, and leave both tag inputs blank. For an explicit
refresh even when unchanged, specify both current exact stable tags.
`publish=false` remains tests only. A scheduled or manual production run is
serialized; a newer pending run may supersede a queued run, but does not
cancel one already running or awaiting approval. Inspect the currently active
run before manual dispatch.

### Initial setup or manual exact-tag fallback

The [owner activation helper](owner-activate-feed.sh) is deliberately run on
the owner's authenticated trusted computer (not CI or a public shell).
Inspect the source from the exact reviewed main commit before use. It refuses
an existing unrelated Pages site or unexpected environment policies. It
creates no release, edits no DNS record, and installs no package. Start with:

```bash
bash packaging/feed/owner-activate-feed.sh preflight
bash packaging/feed/owner-activate-feed.sh setup
# Only after owner verifies domain ownership: configure DNS CNAME packages -> palgogo.github.io (DNS only).
# Wait for certificate, then:
bash packaging/feed/owner-activate-feed.sh enforce-https
# Trusted owner machine with encrypted offline backup; no private key in chat.
bash packaging/feed/owner-activate-feed.sh create-key
bash packaging/feed/owner-activate-feed.sh upload-key
# Only after both exact stable releases have been published:
bash packaging/feed/owner-activate-feed.sh promote vYYYY.MM.DD.N siq-pack-vYYYY.MM.DD.N
```

Approve the protected signing job only after reviewing the exact stable tags.
The original Pages reviewer remains a second gate until the migration above. After verified first deployment, unset
`PACKAGE_FEED_ALLOW_INITIAL`. Preserve the protected offline primary-key
backup, independently communicate the public fingerprint, and update the
activation status in this guide. Never use a disposable CI key.


1. Review and merge separately reviewed package and feed drafts first. Publish actual **stable** GitHub Releases for both sources (not draft/prerelease). Maker tags `vYYYY.MM.DD.N`; SI CLI tags `siq-pack-vYYYY.MM.DD.N`; both point to the exact approved source, immutable assets, canonical same-day increment. Current preview artifacts are deliberately rejected by production.
2. In the existing public `Palgogo/SIGameMaker` repository settings, confirm project Pages is unused (no unrelated existing site). The feed is a **whole project-site snapshot**. Enable Pages source **GitHub Actions**, configure only the dedicated `packages.palgogo.com` custom domain with DNS CNAME to `palgogo.github.io`, verify the domain via GitHub’s owner-managed DNS check, and enforce HTTPS once the certificate is ready. Do not move or point the existing engineering blog/domain here. Production promotion must use the exact dedicated host, not a redirected project URL. [GitHub Pages custom workflow guidance](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages). Restrict the `github-pages` deployment environment to `main`. Initial setup retains a second maintainer review for bootstrap; remove only that Pages reviewer after verifying the first deployment, as described above. No automatic Pages settings action is executed by this repo.
3. Create a dedicated OpenPGP signing key (or dedicated signing subkey under an offline primary) under owner control, keep a protected offline backup, record its full primary fingerprint separately, and plan rotation/revocation. Use a universally supported key type (RSA 3072+ with SHA-256); never paste the secret key in chat, commit, file artifact or workflow dispatch input. Create a protected `package-feed-production` GitHub environment, main-only, required reviewer. Put an armored signing private key/subkey **only** in environment secret `PACKAGE_FEED_SIGNING_KEY`, optional passphrase in `PACKAGE_FEED_SIGNING_PASSPHRASE`; variables: `PACKAGE_FEED_FINGERPRINT` (uppercase full primary fingerprint), `PACKAGE_FEED_SITE=https://packages.palgogo.com/palgogo`, `PACKAGE_FEED_ALLOW_INITIAL=1` for the one-time bootstrap. Signing requires an isolated keyring containing exactly this primary. CI imports key in a temporary 0700 directory, removes import file and deletes keyring on exit. Only public key/signatures are deployed. Test feeds use disposable CI-only keys and are never published to Pages.
4. Dispatch **Signed apt and pacman package feed** on `main`, set `publish=true` and exact stable Maker/CLI tag strings. Inspect the exact plan and green signed test/native gates, approve protected signing (and Pages if the legacy reviewer still exists). `publish=false` always builds/tests disposable signed feed only; draft branches cannot publish. Do not create a deployment simply to test an unpublished package. Initial promotion requires both previous-state and project-root 404 to avoid overwriting a site; afterward unset `PACKAGE_FEED_ALLOW_INITIAL`. Normal promotions need no secret editing: select the newest canonical published stable release in each stream, review and approve. A same-version unchanged release can refresh signatures/index validity. An optional protected environment variable `PACKAGE_FEED_EXPECT_PREVIOUS` pins the previously deployed `feed-state.json` SHA-256 for stricter continuity; update it alongside promotions if using this additional check.
5. Independently confirm the deployed key fingerprint through the trusted maintainer channel, then configure clients. APT `Valid-Until` expires after 30 days; the hourly reconciler requests a refresh within seven days of expiry (or manually specify the same stable tags if automation disabled; fail-closed rather than silently accepting indefinitely stale metadata). Monitor release status; do not weaken signatures if an update fails. Key rotation is a separate reviewed migration (distribute new primary fingerprint out of band and verify new client trust, not an automatic key replacement).

## Verification and retention design

- Stable promotions only use fixed first-party repositories and exact canonical tags, explicitly provided or independently discovered. Resolve Git tag to exact commit, verify published/not draft/not prerelease, validate each named native artifact and checksum manifest, internal and external provenance, package architecture/name/versions and CLI binary digest. Never execute release artifacts during production assembly; test installs execute only pinned reviewed packages in disposable containers. Reject unknown, path-traversing, malformed, oversized or TEST-ONLY files and make sure requested release remains current. API assets, tag and release are rechecked during acquisition.
- Fetch prior signed feed state on the fixed HTTPS project URL, verify expected primary fingerprint, refuse all redirects and any host other than the approved dedicated HTTPS domain and version downgrade or changed bytes for the same version. Both package streams must select their newest canonical stable published tag. Recheck the approval plan and deployed signed state throughout preparation and immediately before publication; serialize whole production workflows. One main-only Pages deployment replaces the complete snapshot atomically. No branch, tag or GitHub Release is authored by this feed workflow. Optional state digest pin is an extra operator-controlled rollback guard.
- Each Arch archive package has a detached signature, and the `repo-add` database (`palgogo.db` and `palgogo.files`) is separately detached-signed; pacman requires both database and package signatures. Pages contains regular files, never repo-add symlinks. `apt-ftparchive` creates Packages plus SHA-256 by-hash indexes; Release is signed into InRelease and Release.gpg. Each feed keeps **current + at most one previous** package per stream; Arch database advertises only current, APT selects highest and can retain previous for rollback. Older packages and portable archives stay in immutable Release history. If a client has an old cached index across snapshot change it may need to refresh; signatures/hash mismatches fail closed. 750 MiB feed budget below [Pages' 1 GB site limit](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) (also soft 100 GB monthly bandwidth); no private data, no symlinks, no package cache deployed.
- First-party feed pull requests also exercise live read-only public release discovery and the exact approval-plan recheck, without secrets or a Pages deployment. Push/PR/dispatch build and test use fixed exact previously green Maker #15/#16 and CLI #77/#78 sources/artifacts (historical preview branches remain for explicit artifact rebuild fallback); exact artifact ZIP/digest/commit locks in `test-sources.json`. When the Actions read-only token cannot access an artifact (for example cross-repo or expired), the workflow explicitly rebuilds the exact reviewed source/sequence in pinned package build environments; a digest or provenance mismatch never falls back. Disposable GNU GPG key signs a v1 and v2 public-only test feed. Actual clean Debian 12/Ubuntu 24.04/Arch package-manager HTTP install and upgrade test rejects unsigned index and tampered package and verifies Maker workspace/CLI profile preservation. Signed test artifact contains public key, signed indexes and neutral package payloads only, never the CI keyring or user data. It is not a trusted production repository.
