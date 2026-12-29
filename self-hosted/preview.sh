#!/usr/bin/env bash
# Isolated opt-in preview. No automatic migration or production service actions.
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
root="$(pwd -P)"
die(){ printf 'Preview: %s\n' "$*" >&2; exit 1; }
usage(){
 cat <<'HELP'
Usage: bash preview.sh init
       bash preview.sh copy /absolute/stopped-or-snapshot-data --confirm-stopped
       bash preview.sh node | docker-up | docker-down | docker-ps | docker-logs | probe

PREVIEW_PORT (default 4180; production 4173 forbidden)
PREVIEW_DATA_DIR (default ~/.local/state/sigamemaker-preview/<port>)
Initialize a new dedicated directory before launch. copy requires the source
to be stopped or a consistent offline snapshot; it never changes the source.
HELP
}
command="${1:-help}"
if [[ $command == help || $command == --help || $command == -h ]]; then usage; exit 0; fi
case "$command" in init|copy|node|docker-up|docker-down|docker-ps|docker-logs|probe) ;; *) usage; die "Unknown subcommand";; esac
port="${PREVIEW_PORT:-4180}"
[[ $port =~ ^[0-9]{4,5}$ ]] || die 'Port must be a number between 1024 and 65535.'
port=$((10#$port))
((port>=1024 && port<=65535 && port!=4173)) || die 'Choose a non-production port (1024–65535, not 4173).'
raw="${PREVIEW_DATA_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/sigamemaker-preview/$port}"
[[ $raw == /* && $raw != / && $raw != *$'\n'* && $raw != *$'\r'* && $raw != *:* ]] || die 'Use a safe absolute preview data path.'
data="$(realpath -m -- "$raw")"
# Reject symlink aliases/disguised paths and all use of this checkout's known
# production mount. Existing preview directories require our marker.
[[ $raw == "$data" ]] || die 'Use the canonical absolute path (no symlink, dot or trailing slash).'
live="$(realpath -m -- "$root/data")"
[[ $data != "$live" && $data != "$live/"* && $live != "$data/"* ]] || die 'Refusing working data directory or its parent/child.'
marker="$data/.sigamemaker-preview-v1"
signature='SIGAMEMAKER_PREVIEW_V1'
project="sigamemaker-preview-$port-$(printf '%s' "$data" | sha256sum | cut -c1-12)"
export PREVIEW_PORT="$port" PREVIEW_DATA_DIR="$data"
need_marked(){
 [[ -d "$data" && ! -L "$data" && -f "$marker" && ! -L "$marker" ]] || die 'Initialize a dedicated preview directory first.'
 [[ $(cat -- "$marker") == "$signature" ]] || die 'Invalid preview marker.'
 [[ -z $(find "$data" -type l -print -quit) ]] || die 'Preview data contains symlink; refusing launch.'
 [[ -w "$data" ]] || die 'Preview directory is not writable by this host user.'
}
create_preview(){
 [[ ! -e "$data" && ! -L "$data" ]] || die 'Destination already exists; choose a NEW directory.'
 mkdir -p -- "$(dirname -- "$data")"
 local staging
 staging="$(mktemp -d -- "$(dirname -- "$data")/.sigamemaker-preview-copy.XXXXXX")"
 trap 'if [[ -n ${staging:-} && -d $staging ]]; then rm -rf -- "$staging"; fi' EXIT
 if [[ $# == 1 ]]; then
  local src="$1"
  [[ -d "$src" && ! -L "$src" && "$src" == "$(realpath -- "$src")" ]] || die 'Source must be a canonical real directory.'
  [[ "$src" != "$data" && "$src" != "$data/"* && "$data" != "$src/"* ]] || die 'Source and preview must be disjoint.'
  [[ -z $(find "$src" -type l -print -quit) ]] || die 'Source contains symlinks; make a consistent ordinary copy first.'
  [[ -z $(find "$src" ! -type d ! -type f -print -quit) ]] || die 'Source contains nonregular files.'
  [[ ! -e "$src/.sigamemaker-preview-v1" ]] || die 'Use an offline non-preview snapshot as source (or initialize a fresh preview).'
  cp -a --no-preserve=ownership --reflink=auto -- "$src/." "$staging/"
  diff -qr -- "$src" "$staging" >/dev/null || die 'Copy differs from source. Check the source is stopped.'
 fi
 chmod 700 -- "$staging"
 printf '%s\n' "$signature" > "$staging/.sigamemaker-preview-v1"
 # No-clobber publication; another process cannot replace a live directory.
 mv -T --no-clobber -- "$staging" "$data"
 [[ ! -e "$staging" ]] || die 'Preview path was created concurrently; destination retained.'
 staging=''
 trap - EXIT
 printf 'Initialized isolated preview %s on port %s. No migration performed.\n' "$data" "$port"
}
case "$command" in
 init) [[ $# == 1 ]] || die 'init takes no extra arguments.'; create_preview; exit ;;
 copy) [[ $# == 3 && $3 == --confirm-stopped ]] || die 'copy requires --confirm-stopped after a consistent offline snapshot.'; create_preview "$2"; exit ;;
esac
[[ $# == 1 ]] || die 'Unexpected arguments.'
need_marked
# Docker Compose is used only via its distinct project and explicit file.
# Never touch the project's production Compose file or production data.
docker_env(){
 command -v docker >/dev/null || die 'Docker unavailable; use Node 24 preview.'
 docker compose version >/dev/null || die 'Docker Compose unavailable; use Node preview.'
 local endpoint security
 endpoint="${DOCKER_HOST:-$(docker context inspect --format '{{(index .Endpoints "docker").Host}}')}"
 [[ $endpoint == unix://* ]] || die 'Remote Docker contexts are not supported; use local Docker on the NUC.'
 security="$(docker info --format '{{json .SecurityOptions}}')" || die 'Cannot access Docker daemon.'
 if [[ $security == *rootless* ]]; then
  # Rootless container UID 0 maps to the unprivileged daemon owner on host.
  # Mapping host UID 1000 inside rootless often produces /data EACCES.
  export PREVIEW_CONTAINER_UID=0 PREVIEW_CONTAINER_GID=0
 else
  (( $(id -u) != 0 )) || die 'Run as ordinary user with Docker access, not sudo.'
  export PREVIEW_CONTAINER_UID="$(id -u)" PREVIEW_CONTAINER_GID="$(id -g)"
 fi
}
dc(){ docker compose -p "$project" -f "$root/compose.preview.yaml" "$@"; }
probe(){ curl --fail --silent --show-error --max-time 10 -H 'X-Quiz-Workspace: 1' "http://127.0.0.1:$port/api/workspace"; printf '\n'; }
case "$command" in
 node)
  command -v node >/dev/null || die 'Install Node.js 24 or use Docker.'
  [[ $(node -p 'process.versions.node.split(".")[0]') == 24 ]] || die 'Node.js 24 required.'
  printf 'Isolated preview: http://127.0.0.1:%s/ (data %s)\n' "$port" "$data"
  exec env DATA_DIR="$data" PORT="$port" HOST=127.0.0.1 WORKSPACE_PREVIEW=1 node server.mjs
  ;;
 docker-up)
  docker_env
  # Do not silently rebuild/recreate a running preview; explicit down first.
  [[ -z $(dc ps -q editor) ]] || die 'Preview container already running; use probe or explicit docker-down.'
  if ! dc up -d --build --wait; then
   printf '%s\n' 'Preview failed to start. No working service changed. If Docker address pools are exhausted, stop this isolated container and use bash preview.sh node. Do not prune networks automatically.' >&2
   exit 1
  fi
  probe
  ;;
 docker-down) docker_env; dc down ;;
 docker-ps) docker_env; dc ps ;;
 docker-logs) docker_env; dc logs --tail=80 editor ;;
 probe) probe ;;
esac
