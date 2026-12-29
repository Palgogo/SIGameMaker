# Palgogo signed native Linux feed (prototype; not live)

One static project site for both independently versioned native packages:
`sigamemaker` (editor) and `siq-pack` (Rust CLI). GitHub Releases retain complete release history and portable archives; this feed offers signed native packages for regular APT and pacman updates. Initial platform: x86_64 Debian 12/Ubuntu 24.04 and Arch/Omarchy. No ARM, macOS or Windows certification yet. GitHub Packages' supported registries do not include APT or pacman ([GitHub Packages](https://docs.github.com/en/packages/learn-github-packages/introduction-to-github-packages)); a signed static repository on the existing public Maker project's GitHub Pages works without a custom daemon/domain.

**The prototype does not enable Pages, create a real signing key, tag or publish a release, or change any local service.** The URLs and setup commands below are for after the owner has activated the feed and verified the fingerprint, not instructions to install a current preview.

## One-time client bootstrap after activation

Obtain the **full signing primary fingerprint independently from the maintainer** (for example a verified owner message or separately authenticated documentation). Never trust a fingerprint simply because it is served alongside a key; an attacker controlling the site could replace both. Confirm the exact project URL. Download and inspect the key without importing it into a system keyring:

```sh
url='https://palgogo.github.io/SIGameMaker/palgogo'
curl --proto '=https' --tlsv1.2 -fsSLo /tmp/palgogo-feed.asc "$url/key.asc"
gpg --show-keys --with-fingerprint /tmp/palgogo-feed.asc
# STOP unless the entire primary fingerprint exactly equals the independently confirmed value.
```

### Debian / Ubuntu

Install the independently verified public key as a dedicated scoped keyring, then set a Deb822 source. Do not use global `apt-key`, `trusted=yes`, or insecure update flags.

```sh
sudo install -d -m 755 /etc/apt/keyrings
sudo install -m 644 /tmp/palgogo-feed.asc /etc/apt/keyrings/palgogo.asc
sudo tee /etc/apt/sources.list.d/palgogo.sources >/dev/null <<'SOURCES'
Types: deb
URIs: https://palgogo.github.io/SIGameMaker/palgogo/apt
Suites: stable
Components: main
Architectures: amd64
Signed-By: /etc/apt/keyrings/palgogo.asc
SOURCES
sudo apt update
sudo apt install sigamemaker siq-pack
```

Subsequent ordinary `sudo apt update && sudo apt upgrade` sees promoted versions. APT's unattended-upgrades service is separate; don't assume arbitrary new origins are auto-approved for background unattended installation. APT verifies signed Release metadata and package digests ([apt-secure](https://manpages.debian.org/trixie/apt/apt-secure.8.en.html)).

### Arch / Omarchy

After independently comparing the **entire** primary fingerprint, import and locally certify only that key; pacman trust is system keyring-wide, so do not import a key from an unverified source. Replace `FULL_CONFIRMED_FINGERPRINT` with the exact value, not just a short ID.

```sh
sudo pacman-key --add /tmp/palgogo-feed.asc
sudo pacman-key --lsign-key FULL_CONFIRMED_FINGERPRINT
sudo tee /etc/pacman.d/palgogo.conf >/dev/null <<'CONF'
[palgogo]
SigLevel = Required DatabaseRequired TrustedOnly
Server = https://palgogo.github.io/SIGameMaker/palgogo/arch/$arch
CONF
# Add this one Include after the standard distro repositories if absent.
pacman-conf --repo-list | grep -Fxq palgogo || \
  printf '\nInclude = /etc/pacman.d/palgogo.conf\n' | sudo tee -a /etc/pacman.conf
sudo pacman -Syu
sudo pacman -S palgogo/sigamemaker palgogo/siq-pack
```

Normal `pacman -Syu` then upgrades promoted versions. Keep distro repository order and never perform a partial upgrade (`pacman -Sy` alone). Database and package signatures are both required ([pacman.conf](https://man.archlinux.org/man/pacman.conf.5.en), [repo-add](https://man.archlinux.org/man/repo-add.8)). Omarchy channel changes/refresh can replace `/etc/pacman.conf` wholesale ([upstream update process](https://github.com/omacom/omarchy/blob/quattro/docs/update-process.md)); keep the separate include file and recheck the Include after switching channels/refresh. The idempotent check above restores only that line when absent. We don't patch Omarchy, install a hook, or alter the owner's Linux setup.

Before upgrading, stop the running Maker user service/foreground process and back up native state (see [native package notes](../linux/RELEASE.md)); install/upgrade never migrates or deletes home-directory state or CLI profiles. Restart and check the new version. Package manager source removal/key removal should be an explicit user decision; uninstall doesn't delete user packs. Rollback uses an older reviewed release package and compatible data backup, not automatic downgrade or weakened trust.

## Maintainer: initial setup only, then protected promotion

1. Review and merge separately reviewed package and feed drafts first. Publish actual **stable** GitHub Releases for both sources (not draft/prerelease). Maker tags `vYYYY.MM.DD.N`; SI CLI tags `siq-pack-vYYYY.MM.DD.N`; both point to the exact approved source, immutable assets, canonical same-day increment. Current preview artifacts are deliberately rejected by production.
2. In the existing public `Palgogo/SIGameMaker` repository settings, confirm project Pages is unused (no existing site/custom domain). The feed is a **whole project-site snapshot**; do not activate it over an unrelated site, blog or custom domain. Enable Pages source **GitHub Actions** manually. Do not move or point the existing engineering blog/domain here. [GitHub Pages custom workflow guidance](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages). Restrict the `github-pages` deployment environment to `main` and add a required maintainer review. No Pages settings action is executed by this repo.
3. Create a dedicated OpenPGP signing key (or dedicated signing subkey under an offline primary) under owner control, keep a protected offline backup, record its full primary fingerprint separately, and plan rotation/revocation. Use a universally supported key type (RSA 3072+ with SHA-256); never paste the secret key in chat, commit, file artifact or workflow dispatch input. Create a protected `package-feed-production` GitHub environment, main-only, required reviewer. Put an armored signing private key/subkey **only** in environment secret `PACKAGE_FEED_SIGNING_KEY`, optional passphrase in `PACKAGE_FEED_SIGNING_PASSPHRASE`; variables: `PACKAGE_FEED_FINGERPRINT` (uppercase full primary fingerprint), `PACKAGE_FEED_SITE=https://palgogo.github.io/SIGameMaker/palgogo`, `PACKAGE_FEED_ALLOW_INITIAL=1` for the one-time bootstrap. Signing requires an isolated keyring containing exactly this primary. CI imports key in a temporary 0700 directory, removes import file and deletes keyring on exit. Only public key/signatures are deployed. Test feeds use disposable CI-only keys and are never published to Pages.
4. Dispatch **Signed apt and pacman package feed** on `main`, set `publish=true` and exact stable Maker/CLI tag strings. Inspect the green signed test/native gates, approve protected signing and deployment jobs. `publish=false` always builds/tests disposable signed feed only; draft branches cannot publish. Do not create a deployment simply to test an unpublished package. Initial promotion requires both previous-state and project-root 404 to avoid overwriting a site; afterward unset `PACKAGE_FEED_ALLOW_INITIAL`. Normal promotions need no secret editing: select the newest canonical published stable release in each stream, review and approve. A same-version unchanged release can refresh signatures/index validity. An optional protected environment variable `PACKAGE_FEED_EXPECT_PREVIOUS` pins the previously deployed `feed-state.json` SHA-256 for stricter continuity; update it alongside promotions if using this additional check.
5. Independently confirm the deployed key fingerprint through the trusted maintainer channel, then configure clients. APT `Valid-Until` expires after 30 days; refresh with the same stable tags before expiry if no new release (fail-closed rather than silently accepting indefinitely stale metadata). Monitor release status; do not weaken signatures if an update fails. Key rotation is a separate reviewed migration (distribute new primary fingerprint out of band and verify new client trust, not an automatic key replacement).

## Verification and retention design

- Stable promotions only use fixed first-party repositories and explicit canonical tags. Resolve Git tag to exact commit, verify published/not draft/not prerelease, validate each named native artifact and checksum manifest, internal and external provenance, package architecture/name/versions and CLI binary digest. Never execute release artifacts during production assembly; test installs execute only pinned reviewed packages in disposable containers. Reject unknown, path-traversing, malformed, oversized or TEST-ONLY files and make sure requested release remains current. API assets, tag and release are rechecked during acquisition.
- Fetch prior signed feed state on the fixed HTTPS project URL, verify expected primary fingerprint, refuse arbitrary redirects/custom domains and version downgrade or changed bytes for the same version. Both package streams must select their newest canonical stable published tag. Recheck deployed state before publication, serialize whole production workflows; one protected Pages deployment replaces the complete snapshot atomically. No branch or tag is authored by this workflow. Optional state digest pin is an extra operator-controlled rollback guard.
- Each Arch archive package has a detached signature, and the `repo-add` database (`palgogo.db` and `palgogo.files`) is separately detached-signed; pacman requires both database and package signatures. Pages contains regular files, never repo-add symlinks. `apt-ftparchive` creates Packages plus SHA-256 by-hash indexes; Release is signed into InRelease and Release.gpg. Each feed keeps **current + at most one previous** package per stream; Arch database advertises only current, APT selects highest and can retain previous for rollback. Older packages and portable archives stay in immutable Release history. If a client has an old cached index across snapshot change it may need to refresh; signatures/hash mismatches fail closed. 750 MiB feed budget below [Pages' 1 GB site limit](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) (also soft 100 GB monthly bandwidth); no private data, no symlinks, no package cache deployed.
- Push/PR/dispatch build and test use fixed exact previously green Maker #15/#16 and CLI #77/#78 sources/artifacts; exact artifact ZIP/digest/commit locks in `test-sources.json`. When the Actions read-only token cannot access an artifact (for example cross-repo or expired), the workflow explicitly rebuilds the exact reviewed source/sequence in pinned package build environments; a digest or provenance mismatch never falls back. Disposable GNU GPG key signs a v1 and v2 public-only test feed. Actual clean Debian 12/Ubuntu 24.04/Arch package-manager HTTP install and upgrade test rejects unsigned index and tampered package and verifies Maker workspace/CLI profile preservation. Signed test artifact contains public key, signed indexes and neutral package payloads only, never the CI keyring or user data. It is not a trusted production repository.
