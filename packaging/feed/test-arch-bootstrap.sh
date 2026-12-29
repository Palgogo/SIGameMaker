#!/usr/bin/env bash
# Deterministic isolated verification-path and no-sudo regression tests.
set -Eeuo pipefail
export LC_ALL=C
script=$(realpath "$(dirname "$0")/arch-bootstrap.sh")
bash -n "$script"
t=$(mktemp -d)
trap 'gpgconf --homedir "$t/signer" --kill gpg-agent || true; rm -rf "$t"' EXIT
mkdir -m 700 "$t/signer" "$t/fixture" "$t/bin"
export GNUPGHOME="$t/signer" BOOTSTRAP_FIXTURE="$t/fixture" SUDO_MARKER="$t/sudo-called"
gpg --batch --pinentry-mode loopback --passphrase '' --quick-generate-key 'CI bootstrap only' rsa2048 sign 1d
fp=$(gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr"{print $10;exit}')
test "${#fp}" = 40
gpg --batch --armor --export "$fp" > "$t/fixture/key.asc"
mkdir -p "$t/fixture/arch/x86_64"
printf 'neutral signed database fixture\n' > "$t/fixture/arch/x86_64/palgogo.db"
gpg --batch --pinentry-mode loopback --passphrase '' --detach-sign "$t/fixture/arch/x86_64/palgogo.db"
# Substitute only the static trust pin in a disposable TEST-ONLY copy. The shipping
# helper has no environment override or option to skip the pinned identity.
sed "s/^readonly expected='[0-9A-F]*'/readonly expected='$fp'/" "$script" > "$t/test-bootstrap.sh"
grep -Fx "readonly expected='$fp'" "$t/test-bootstrap.sh"
cat > "$t/bin/curl" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
dst= url=
while [[ $# -gt 0 ]]; do
  case "$1" in
    --output) dst=$2; shift 2 ;;
    --write-out|--proto|--tlsv1.2|--max-time|--max-redirs)
      if [[ $1 == --tlsv1.2 ]]; then shift; else shift 2; fi ;;
    --silent|--show-error|--fail) shift ;;
    https://packages.palgogo.com/palgogo/*) url=${1#https://packages.palgogo.com/palgogo/}; shift ;;
    *) exit 91 ;;
  esac
done
[[ -n "$dst" && -n "$url" ]]
cp -- "$BOOTSTRAP_FIXTURE/$url" "$dst"
printf 200
STUB
cat > "$t/bin/sudo" <<'STUB'
#!/usr/bin/env bash
touch "$SUDO_MARKER"
exit 99
STUB
chmod +x "$t/bin/"*
export PATH="$t/bin:$PATH"
bash "$t/test-bootstrap.sh" --check
test ! -e "$SUDO_MARKER"
if bash "$script" --check; then echo 'wrong fingerprint accepted' >&2; exit 1; fi
if bash "$script" --setup; then echo 'wrong fingerprint accepted' >&2; exit 1; fi
test ! -e "$SUDO_MARKER"
printf 'tampered\n' >> "$t/fixture/arch/x86_64/palgogo.db"
if bash "$t/test-bootstrap.sh" --check; then echo 'tampered database accepted' >&2; exit 1; fi
if bash "$t/test-bootstrap.sh" --setup; then echo 'tampered database accepted' >&2; exit 1; fi
test ! -e "$SUDO_MARKER"
printf 'Bootstrap trust tests passed: valid signature, wrong key and tampered database rejected before sudo.\n'
