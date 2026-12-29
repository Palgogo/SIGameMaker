#!/usr/bin/env bash
# Actual reviewed package artifacts where readable; otherwise rebuild exact
# reviewed source/sequence in pinned toolchains. Never substitute arbitrary data.
set -euo pipefail
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
out=$(realpath -m "${1:?output directory}")
mkdir -p "$out"
meta() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]][sys.argv[3]][sys.argv[4]])' "$repo/packaging/feed/test-sources.json" "$1" "$2" "$3"; }
checkout() {
  local name=$1 sha=$2 target=$3 url
  if [[ $name == sigamemaker ]]; then url=https://github.com/Palgogo/SIGameMaker.git; else url=https://github.com/Palgogo/SI.git; fi
  git init "$target"; git -C "$target" remote add origin "$url"
  git -C "$target" fetch --depth 1 origin "$sha"; git -C "$target" checkout --detach FETCH_HEAD
  [[ $(git -C "$target" rev-parse HEAD) == "$sha" ]]
}
for version in v1 v2; do
  for name in sigamemaker siq-pack; do
    destination="$out/$version/$name";mkdir -p "$(dirname "$destination")"
    if python3 "$repo/packaging/feed/fetch-test-artifacts.py" "$version" "$name" "$destination"; then continue; else code=$?; fi
    [[ $code == 4 ]] || exit "$code"
    source="$out/source-$version-$name";commit=$(meta "$version" "$name" commit);seq=$(meta "$version" "$name" sequence)
    checkout "$name" "$commit" "$source"
    if [[ $name == sigamemaker ]]; then
      (cd "$source" && python3 packaging/linux/build.py --sequence "$seq" --output "$destination" --cache "$out/node-cache")
    else
      # Same pinned Debian baseline as the actual CLI CD; cache only build deps.
      mkdir -p "$out/rust-cache"
      docker run --rm --platform linux/amd64 -v "$source:/source" -v "$out/$version:/dist" -v "$out/rust-cache:/cache" \
        debian:12-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c bash -euo pipefail -c '
        apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl git build-essential python3 binutils dpkg-dev
        export RUSTUP_HOME=/cache/rustup CARGO_HOME=/cache/cargo CARGO_TARGET_DIR=/cache/target
        if [[ ! -x /cache/cargo/bin/rustup ]]; then
          curl -fsSLo /tmp/rustup-init https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init
          curl -fsSLo /tmp/rustup-init.sha256 https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init.sha256
          (cd /tmp && sha256sum -c rustup-init.sha256); chmod +x /tmp/rustup-init
          /tmp/rustup-init -y --profile minimal --default-toolchain none
        fi
        export PATH=/cache/cargo/bin:$PATH SIQ_REQUIRE_BASELINE=2.36
        bash /source/rust/cli-packaging/build-linux.sh /dist/siq-pack --sequence "$1"
        ' bash "$seq"
      docker run --rm --platform linux/amd64 -v "$destination:/dist" \
        archlinux:base-devel@sha256:b24d40a3edadc14246e3a45f250e92e4f3b64a2ba56d0ba9af91e22e3f5f9dd8 bash -euo pipefail -c '
          pacman -Syu --noconfirm --needed curl ca-certificates libgcc
          useradd -m builder; chown -R builder /dist
          runuser -u builder -- bash -c "cd /dist && makepkg --noconfirm --cleanbuild --clean"
          cd /dist; sha256sum ./*.pkg.tar.zst > ARCH-SHA256SUMS
        '
      # Ensure owner can read/remove these neutral outputs on the runner.
      sudo chown -R "$(id -u):$(id -g)" "$destination"
    fi
    echo "Rebuilt actual reviewed source $name $commit sequence $seq (not a published release)"
  done
done
