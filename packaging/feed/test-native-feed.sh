#!/usr/bin/env bash
# Actual HTTP repo lifecycle in a disposable container; no host package install.
set -Eeuo pipefail
trap 'echo "Feed smoke failed at line $LINENO: $BASH_COMMAND" >&2' ERR
[[ ${FEED_TEST_CONTAINER:-} == 1 && $EUID == 0 ]]
distro=${1:?distro}; root=${2:?artifact root}; tests=${3:?Maker test script}
first="$root/v1"; second="$root/v2"; fp=$(cat "$first/fingerprint.txt")
[[ "$fp" == "$(cat "$second/fingerprint.txt")" ]]
keyfp=$(gpg --batch --with-colons --show-keys "$first/key.asc" | awk -F: '$1=="fpr"{print $10;exit}')
[[ "$fp" == "$keyfp" ]]
useradd -m feeduser; home=$(getent passwd feeduser | cut -d: -f6)
run() { runuser -u feeduser -- env HOME="$home" XDG_CONFIG_HOME="$home/.config" PATH="$PATH" "$@"; }
work=$(mktemp -d);chmod 755 "$work"; cp -a "$first" "$work/v1"; cp -a "$second" "$work/v2"; chmod -R a+rX "$work"
# CI snapshots can be generated within the same HTTP Last-Modified second.
# Model successive deployments, not identical mtime conditional GETs (304).
# Changing the fixture file mtimes does not change any signed bytes.
find "$work/v1" -type f -exec touch -m -d "10 minutes ago" {} +
find "$work/v2" -type f -exec touch -m {} +
ln -s "$work/v1" "$work/current"
python3 -m http.server 8765 --bind 127.0.0.1 --directory "$work/current" >"$work/http.log" 2>&1 &
server=$!; trap 'kill "$server" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -fsS http://127.0.0.1:8765/feed-state.json >/dev/null && break; sleep .1; done
version() { python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["current"][sys.argv[2]][sys.argv[3]])' "$1/feed-state.json" "$2" "$3"; }
if [[ $distro == arch ]]; then
  pacman-key --init; pacman-key --populate archlinux
  pacman-key --add "$first/key.asc"; pacman-key --lsign-key "$fp"
  cat >> /etc/pacman.conf <<CONF
[palgogo]
SigLevel = Required DatabaseRequired TrustedOnly
Server = http://127.0.0.1:8765/arch/\$arch
CONF
  pacman -Syy --noconfirm
  pacman -S --noconfirm palgogo/sigamemaker palgogo/siq-pack
  expected_field=arch_version
  installed() { pacman -Q "$1" | awk '{print $2}'; }
else
  install -d -m755 /etc/apt/keyrings; install -m644 "$first/key.asc" /etc/apt/keyrings/palgogo.asc
  cat > /etc/apt/sources.list.d/palgogo.sources <<CONF
Types: deb
URIs: http://127.0.0.1:8765/apt
Suites: stable
Components: main
Architectures: amd64
Signed-By: /etc/apt/keyrings/palgogo.asc
CONF
  apt-get -o APT::Update::Error-Mode=any update
  DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends sigamemaker siq-pack
  expected_field=debian_version
  installed() { dpkg-query -W -f='${Version}' "$1"; }
fi
for name in sigamemaker siq-pack; do [[ $(installed "$name") == "$(version "$first" "$name" "$expected_field")" ]]; done
run bash "$tests" "$home/maker" initialize "$(version "$first" sigamemaker version)"
run siq-pack ws --profile feed-smoke --url http://127.0.0.1:4198 profile set --json
profile="$home/.config/siq-pack/profiles/feed-smoke.json";draft="$home/maker/state/workspace.json"
profile_hash=$(sha256sum "$profile" | cut -d' ' -f1); draft_hash=$(sha256sum "$draft" | cut -d' ' -f1)
ln -s "$work/v2" "$work/next"; mv -Tf "$work/next" "$work/current"
# Reject a modified/unsigned index before trusting the second feed; force refresh.
if [[ $distro == arch ]]; then
  mv "$work/v2/arch/x86_64/palgogo.db.sig" "$work/unsigned.sig"
  if pacman -Syy --noconfirm >"$work/unsigned.log" 2>&1; then cat "$work/unsigned.log"; exit 1; fi
  cat "$work/unsigned.log"; grep -Ei 'signature|invalid|corrupt|palgogo.db.sig' "$work/unsigned.log"
  mv "$work/unsigned.sig" "$work/v2/arch/x86_64/palgogo.db.sig"
  pacman -Syy --noconfirm
  package=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["current"]["siq-pack"]["arch"]["filename"])' "$second/feed-state.json")
  cp "$work/v2/arch/x86_64/$package" "$work/untampered"
  # Same-length corruption bypasses transfer size checks and must fail
  # cryptographic package integrity/signature verification.
  python3 - "$work/v2/arch/x86_64/$package" <<'PYCODE'
import sys
with open(sys.argv[1],'r+b') as f:
    f.seek(0,2); f.seek(f.tell()//2); b=f.read(1); f.seek(-1,1); f.write(bytes([b[0]^1]))
PYCODE
  # Remove only this disposable new package cache, never an actual user's cache.
  rm -f "/var/cache/pacman/pkg/$package" "/var/cache/pacman/pkg/$package.sig"
  if pacman -S --noconfirm palgogo/siq-pack >"$work/tamper.log" 2>&1; then cat "$work/tamper.log"; exit 1; fi
  cat "$work/tamper.log"; grep -Ei 'signature|invalid|corrupt|integrity|checksum' "$work/tamper.log"
  [[ $(installed siq-pack) == "$(version "$first" siq-pack arch_version)" ]]
  mv "$work/untampered" "$work/v2/arch/x86_64/$package"
  rm -f "/var/cache/pacman/pkg/$package" "/var/cache/pacman/pkg/$package.sig"
  pacman -Syu --noconfirm
else
  mv "$work/v2/apt/dists/stable/InRelease" "$work/signed"
  mv "$work/v2/apt/dists/stable/Release.gpg" "$work/signed-gpg"
  if apt-get -o APT::Update::Error-Mode=any update >"$work/unsigned.log" 2>&1; then cat "$work/unsigned.log"; exit 1; fi
  cat "$work/unsigned.log"; grep -Ei 'signed|signature|authenticated' "$work/unsigned.log"
  mv "$work/signed" "$work/v2/apt/dists/stable/InRelease"
  mv "$work/signed-gpg" "$work/v2/apt/dists/stable/Release.gpg"
  apt-get -o APT::Update::Error-Mode=any update
  package=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["current"]["siq-pack"]["deb"]["filename"])' "$second/feed-state.json")
  cp "$work/v2/apt/pool/main/siq-pack/$package" "$work/untampered"
  python3 - "$work/v2/apt/pool/main/siq-pack/$package" <<'PYCODE'
import sys
with open(sys.argv[1],'r+b') as f:
    f.seek(0,2); f.seek(f.tell()//2); b=f.read(1); f.seek(-1,1); f.write(bytes([b[0]^1]))
PYCODE
  mkdir "$work/download";chmod 777 "$work/download"
  if (cd "$work/download"; apt-get download "siq-pack=$(version "$second" siq-pack debian_version)") >"$work/tamper.log" 2>&1; then cat "$work/tamper.log"; exit 1; fi
  cat "$work/tamper.log";grep -Ei 'Hash Sum mismatch|File has unexpected size|Hashes' "$work/tamper.log"
  mv "$work/untampered" "$work/v2/apt/pool/main/siq-pack/$package"
  DEBIAN_FRONTEND=noninteractive apt-get install --only-upgrade -y sigamemaker siq-pack
fi
for name in sigamemaker siq-pack; do [[ $(installed "$name") == "$(version "$second" "$name" "$expected_field")" ]]; done
[[ $(sha256sum "$profile" | cut -d' ' -f1) == "$profile_hash" && $(sha256sum "$draft" | cut -d' ' -f1) == "$draft_hash" ]]
run bash "$tests" "$home/maker" update "$(version "$second" sigamemaker version)"
run siq-pack ws --profile feed-smoke profile show --stored --json
# Real CLI against installed Maker server, not a mock.
runuser -u feeduser -- env HOME="$home" SIGAMEMAKER_PORT=4198 SIGAMEMAKER_DATA_DIR="$home/maker/state" sigamemaker run >"$work/editor.log" 2>&1 &
editor=$!; trap 'kill "$editor" "$server" 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -fsS http://127.0.0.1:4198/api/workspace -H 'X-Quiz-Workspace: 1' >/dev/null && break; sleep .1; done
run siq-pack ws --url http://127.0.0.1:4198 list --json | grep -q 'Packaging test'
kill "$editor";wait "$editor" || true
trap 'kill "$server" 2>/dev/null || true' EXIT
if [[ $distro == arch ]]; then pacman -R --noconfirm sigamemaker siq-pack; else apt-get purge -y sigamemaker siq-pack; fi
[[ -f "$draft" && $(sha256sum "$profile" | cut -d' ' -f1) == "$profile_hash" ]]
echo "PASS $distro signed native HTTP repo install/upgrade, unsigned index + tampered package rejection, real Maker/CLI and persistent user data"
