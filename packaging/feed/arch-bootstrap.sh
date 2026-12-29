#!/usr/bin/env bash
# First-time, user-invoked trust bootstrap for the Palgogo Arch/Omarchy feed.
# This script is distributed from the source repository (not the package host).
set -Eeuo pipefail
umask 077
readonly expected='FAE0D6E21DF14D8CE45320F166382279DC48AEA8'
readonly base='https://packages.palgogo.com/palgogo'
readonly include='/etc/pacman.d/palgogo.conf'
readonly pacconf='/etc/pacman.conf'
die() { printf 'STOP: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null || die "Required command missing: $1"; }
mode=${1:---setup}
[[ $# -le 1 ]] || die 'Use --setup, --install or --check.'
case "$mode" in
  --setup|--install|--check) ;;
  --help|-h)
    printf '%s\n' 'Usage: bash arch-bootstrap.sh [--setup | --install | --check]' \
      '--setup (default): verify trust, add repository, no upgrade/install.' \
      '--install: additionally run the normal system update and install both packages.' \
      '--check: verify the remote key/database without changing your system.'
    exit 0 ;;
  *) die 'Use --setup, --install or --check.' ;;
esac
need curl; need gpg; need awk; need mktemp
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -m 700 "$work/gpg"
fetch() {
  local path=$1 dest=$2 result
  result=$(curl --silent --show-error --fail --proto '=https' --tlsv1.2 \
    --max-time 60 --max-redirs 0 --output "$dest" --write-out '%{http_code}' "$base/$path")
  [[ "$result" == 200 ]] || die "Expected direct HTTPS 200 for $path (got $result)."
}
# No privileged command, config edit or system keyring change before this check.
fetch key.asc "$work/key.asc"
actual=$(gpg --no-options --homedir "$work/gpg" --no-autostart --batch --show-keys --with-colons "$work/key.asc" \
  | awk -F: '$1=="pub"{p=1;next} $1=="fpr"&&p{print toupper($10);p=0}')
[[ "$actual" == "$expected" ]] || die 'Feed primary key does not match the pinned maintainer key, or multiple keys were supplied.'
gpg --no-options --homedir "$work/gpg" --no-autostart --batch --dearmor --output "$work/public.gpg" "$work/key.asc"
fetch arch/x86_64/palgogo.db "$work/palgogo.db"
fetch arch/x86_64/palgogo.db.sig "$work/palgogo.db.sig"
if ! gpg --no-options --homedir "$work/gpg" --no-autostart --batch --no-default-keyring \
  --keyring "$work/public.gpg" --no-auto-key-retrieve --verify "$work/palgogo.db.sig" "$work/palgogo.db" >"$work/verify.log" 2>&1; then
  cat "$work/verify.log" >&2
  die 'The package database signature could not be verified using the pinned key.'
fi
printf 'Verified the pinned Palgogo repository key and signed package database.\n'
if [[ "$mode" == --check ]]; then exit 0; fi
[[ "$(uname -m)" == x86_64 ]] || die 'The current feed supports x86_64 Arch/Omarchy only.'
[[ $EUID -ne 0 ]] || die 'Run as your normal user, not with sudo; this helper requests sudo only for system changes.'
need pacman; need pacman-key; need pacman-conf; need sudo; need sha256sum; need grep
cat >"$work/palgogo.conf" <<'CONF'
[palgogo]
SigLevel = Required DatabaseRequired TrustedOnly
Server = https://packages.palgogo.com/palgogo/arch/$arch
CONF
# Ask pacman itself to normalize the requested signature policy; do not rely on wording.
{
  printf '[options]\nArchitecture = x86_64\n'
  cat "$work/palgogo.conf"
} > "$work/reference.conf"
reference_sig=$(pacman-conf --config "$work/reference.conf" --repo palgogo SigLevel)
reference_server=$(pacman-conf --config "$work/reference.conf" --repo palgogo Server)
[[ -n "$reference_sig" && "$reference_server" == "$base/arch/x86_64" ]] || die 'Cannot validate pacman signature policy.'
has_repo() { pacman-conf --repo-list | grep -Fxq palgogo; }
check_repo() {
  [[ "$(pacman-conf --repo palgogo Server)" == "$reference_server" &&
     "$(pacman-conf --repo palgogo SigLevel)" == "$reference_sig" ]] || die 'Existing Palgogo repository has unexpected server or signature policy. Inspect it; refusing to overwrite.'
}
# Inspect an existing configuration before making any change. Never replace arbitrary files.
pacman-conf --repo-list >/dev/null
if [[ -e "$include" || -L "$include" ]]; then
  [[ -f "$include" && ! -L "$include" ]] &&
    [[ "$(sha256sum "$work/palgogo.conf" | awk '{print $1}')" == "$(sha256sum "$include" | awk '{print $1}')" ]] \
    || die "Existing $include differs; inspect it first."
fi
if has_repo; then check_repo; fi
[[ -f "$pacconf" && ! -L "$pacconf" ]] || die "Unexpected configuration file: $pacconf"
printf 'Adding only the verified public key to the pacman keyring and registering [palgogo].\n'
sudo -v
sudo pacman-key --add "$work/key.asc"
sudo pacman-key --lsign-key "$expected"
if ! has_repo; then
  if [[ ! -e "$include" ]]; then sudo install -m 644 "$work/palgogo.conf" "$include"; fi
  backup=$(sudo mktemp /etc/pacman.conf.before-palgogo.XXXXXX)
  sudo cp -a -- "$pacconf" "$backup"
  printf '\nInclude = %s\n' "$include" | sudo tee -a "$pacconf" >/dev/null
  printf 'Previous pacman.conf saved at %s\n' "$backup"
fi
has_repo || die 'Palgogo repository not registered.'
check_repo
printf 'Repository configured with required trusted package and database signatures.\n'
if [[ "$mode" == --setup ]]; then
  if command -v omarchy >/dev/null; then
    printf '%s\n' 'Next: omarchy update && omarchy pkg add sigamemaker siq-pack'
  else
    printf '%s\n' 'Next: sudo pacman -Syu --needed palgogo/sigamemaker palgogo/siq-pack'
  fi
  exit 0
fi
# Explicit --install authorizes a normal full-system update, not a partial sync.
if command -v omarchy >/dev/null; then
  omarchy update
  has_repo || die 'Omarchy replaced pacman.conf during the update. Run this helper again to restore the include.'
  check_repo
  # Fully qualify the origin so a same-name package from another repo cannot win.
  sudo pacman -S --needed palgogo/sigamemaker palgogo/siq-pack
else
  sudo pacman -Syu --needed palgogo/sigamemaker palgogo/siq-pack
fi
pacman -Q sigamemaker siq-pack
