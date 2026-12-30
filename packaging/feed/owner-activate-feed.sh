#!/usr/bin/env bash
# Owner-run, reviewed activation helper. No package installation, DNS edits, or release creation.
set +x
set -Eeuo pipefail
umask 077
readonly repo=Palgogo/SIGameMaker owner=Palgogo owner_id=22743599
readonly signing_env=package-feed-production pages_env=github-pages
readonly host=packages.palgogo.com site=https://packages.palgogo.com
readonly keyhome="$HOME/.local/share/palgogo-package-signing"
fail(){ printf 'STOP: %s\n' "$*" >&2; exit 1; }
need(){ command -v "$1" >/dev/null || fail "Install $1 first"; }
require_owner(){
  need gh; need jq
  [[ $(gh api user --jq .login) == "$owner" ]] || fail 'Authenticate as Palgogo using your own gh login.'
  gh api "repos/$repo" | jq -e '.permissions.admin and (.default_branch=="main") and (.private|not)' >/dev/null || fail 'Expected public main repository and admin permission.'
}
route(){
  need curl
  local reply code redirect
  reply=$(curl --silent --show-error --max-time 30 --max-redirs 0 --output /dev/null --write-out '%{http_code} %{redirect_url}' "$site/") || fail 'Cannot verify fixed Pages HTTPS route.'
  read -r code redirect <<<"$reply"
  [[ -z "$redirect" && ( $code == 404 || $code == 200 ) ]] || fail "Fixed Pages URL not direct HTTPS (HTTP $code, redirect $redirect). Do not alter another site/domain. Resolve hosting first."
  printf '%s\n' "$code"
}
# Signing always requires the sole owner. Pages may retain the legacy owner
# gate during rollout, or be main-only with no reviewer after owner migration.
verify_env(){
  local e=$1 mode=${2:-either} p="repos/$repo/environments/$1" policy info
  info=$(gh api "$p")
  jq -e --argjson owner "$owner_id" --arg e "$e" --arg signing "$signing_env" --arg mode "$mode" '
    def reviewed: any(.protection_rules[]; .type=="required_reviewers" and .prevent_self_review==false and (.reviewers|length)==1 and .reviewers[0].reviewer.id==$owner);
    def automatic: all(.protection_rules[]; .type!="required_reviewers");
    .deployment_branch_policy.custom_branch_policies == true and
    (if $e==$signing then reviewed
     elif $mode=="automatic" then automatic
     else (reviewed or automatic) end)' <<<"$info" >/dev/null || fail "Unexpected environment $e policy. Inspect it manually; not modifying it."
  policy=$(gh api "$p/deployment-branch-policies")
  jq -e '.total_count==1 and .branch_policies[0].name=="main" and .branch_policies[0].type=="branch"' <<<"$policy" >/dev/null || fail "Unexpected branch policy on $e. Inspect manually, do not replace it."
}
enable_auto(){
  require_owner; pages_ready; [[ $(route) == 200 ]] || fail 'Existing production site required; finish initial promotion.'
  verify_env "$signing_env"; verify_env "$pages_env" automatic
  [[ $(gh variable list -R "$repo" --env "$signing_env" --json name --jq '[.[].name | select(.=="PACKAGE_FEED_ALLOW_INITIAL")] | length') == 0 ]] || fail 'Remove one-time initial bootstrap variable first.'
  gh variable set PACKAGE_FEED_AUTO_ENABLED -R "$repo" --body 1
  printf 'Hourly stable release discovery enabled; signing approval remains required. No run dispatched.\n'
}
setup(){
  local names e p verified first=0
  require_owner
  [[ -t 0 ]] || fail "Interactive owner terminal required."
  read -rp "Confirm packages.palgogo.com (or palgogo.com) is verified in GitHub account Pages settings. Type VERIFIED: " verified
  [[ $verified == VERIFIED ]] || fail "Verify domain ownership before claiming the dedicated subdomain."
  names=$(gh api "repos/$repo/environments" --paginate --jq '.environments[].name')
  for e in "$signing_env" "$pages_env"; do
    p="repos/$repo/environments/$e"
    if grep -Fxq "$e" <<<"$names"; then
      verify_env "$e"
    else
      jq -n --argjson owner "$owner_id" '{prevent_self_review:false,reviewers:[{type:"User",id:$owner}],deployment_branch_policy:{protected_branches:false,custom_branch_policies:true}}' | gh api -X PUT "$p" --input - >/dev/null
      gh api -X POST "$p/deployment-branch-policies" -f name=main -f type=branch >/dev/null
      verify_env "$e"
    fi
  done
  if [[ $(gh api "repos/$repo" --jq .has_pages) == false ]]; then
    gh api -X POST "repos/$repo/pages" -f build_type=workflow >/dev/null
    first=1
  fi
  if [[ $first == 1 ]]; then
    gh api -X PUT "repos/$repo/pages" -f cname="$host" >/dev/null
  fi
  gh api "repos/$repo/pages" | jq -e --arg host "$host" '.build_type=="workflow" and .cname==$host' >/dev/null || fail 'Unexpected existing Pages source/domain; inspect manually. Do not overwrite another site.'
  printf 'Pages and reviewed environments configured, no deployment made.\nSet DNS CNAME packages -> palgogo.github.io, DNS-only, then wait for the valid TLS certificate.\nRun enforce-https when the dedicated site answers directly over HTTPS.\n'
}
pages_ready(){
  gh api "repos/$repo/pages" | jq -e --arg host "$host" --arg site "$site/" '.build_type=="workflow" and .cname==$host and .https_enforced==true and .public==true and (.html_url|sub("/$";""))==($site|sub("/$";""))' >/dev/null || fail 'Dedicated Pages domain and enforced HTTPS must be configured.'
}
https_setup(){
  require_owner
  gh api "repos/$repo/pages" | jq -e --arg host "$host" '.build_type=="workflow" and .cname==$host' >/dev/null || fail 'Dedicated domain not claimed in expected repository.'
  route >/dev/null # curl validates certificate and rejects redirects, no -k
  gh api -X PUT "repos/$repo/pages" -F https_enforced=true >/dev/null
  pages_ready
  printf 'Dedicated Pages HTTPS enforced.
'
}
create_key(){
  need gpg; need tty
  [[ -t 0 ]] || fail 'Interactive owner terminal required.'
  [[ ! -e "$keyhome" ]] || fail "Existing GPG directory $keyhome; inspect, never replace your key."
  local backup fp
  read -rp 'Existing offline encrypted backup directory: ' backup
  [[ -d "$backup" && -w "$backup" ]] || fail 'Offline backup directory must exist and be writable.'
  export GNUPGHOME="$keyhome" GPG_TTY=$(tty)
  install -d -m700 "$GNUPGHOME"
  gpg --quick-generate-key 'Palgogo Linux Package Repository' rsa3072 cert 5y
  fp=$(gpg --with-colons --list-keys | awk -F: '$1=="fpr"{print $10;exit}')
  [[ $fp =~ ^[0-9A-F]{40}$ ]] || fail 'Unexpected primary fingerprint.'
  gpg --quick-add-key "$fp" rsa3072 sign 1y
  printf '%s\n' "$fp" > "$GNUPGHOME/fingerprint.txt"
  gpg --list-secret-keys --with-subkey-fingerprint "$fp"
  # User chose the offline encrypted directory. Never print/export private material to terminal.
  for f in "$backup/palgogo-$fp-secret.asc" "$backup/palgogo-$fp-public.asc" "$backup/$fp.rev"; do [[ ! -e "$f" ]] || fail "Backup already exists: $f"; done
  gpg --armor --export-secret-keys "$fp" > "$backup/palgogo-$fp-secret.asc"
  gpg --armor --export "$fp" > "$backup/palgogo-$fp-public.asc"
  cp "$GNUPGHOME/openpgp-revocs.d/$fp.rev" "$backup/"
  chmod 600 "$backup/palgogo-$fp-secret.asc" "$backup/$fp.rev"
  [[ -s "$backup/palgogo-$fp-secret.asc" && -s "$backup/$fp.rev" ]] || fail 'Backup incomplete.'
  printf 'Public primary fingerprint: %s\nKeep offline backup secure and disconnect it. Never share private key or passphrase.\n' "$fp"
}
upload(){
  [[ $(route) == 404 ]] || fail 'Initial key upload requires unused project site.'
  require_owner; pages_ready; verify_env "$signing_env"; verify_env "$pages_env"
  need gpg; [[ -t 0 ]] || fail 'Interactive owner terminal required.'
  export GNUPGHOME="$keyhome" GPG_TTY=$(tty)
  local fp current secrets pw
  fp=$(cat "$GNUPGHOME/fingerprint.txt")
  [[ $fp =~ ^[0-9A-F]{40}$ ]] || fail 'Unexpected fingerprint.'
  current=$(gpg --with-colons --list-keys | awk -F: '$1=="fpr"{print $10;exit}')
  [[ $fp == "$current" ]] || fail 'Fingerprint and owner keyring mismatch.'
  secrets=$(gh secret list -R "$repo" --env "$signing_env" --json name --jq '.[].name')
  if grep -Eq '^PACKAGE_FEED_SIGNING_(KEY|PASSPHRASE)$' <<<"$secrets"; then fail 'Signing secret already exists; inspect instead of replacing it.'; fi
  # Passphrase enters via pinentry, the signing subkey streams directly into encrypted GH secret.
  # Full secret primary remains backed up offline and is NOT uploaded.
  gpg --armor --export-secret-subkeys "$fp" | gh secret set PACKAGE_FEED_SIGNING_KEY -R "$repo" --env "$signing_env"
  read -rsp 'Signing subkey passphrase (not shown): ' pw; printf '\n'
  [[ -n "$pw" ]] || fail 'Expected passphrase-protected signing key.'
  printf '%s' "$pw" | gh secret set PACKAGE_FEED_SIGNING_PASSPHRASE -R "$repo" --env "$signing_env"
  unset pw
  gh variable set PACKAGE_FEED_FINGERPRINT -R "$repo" --env "$signing_env" --body "$fp"
  gh variable set PACKAGE_FEED_SITE -R "$repo" --env "$signing_env" --body "$site/palgogo"
  gh variable set PACKAGE_FEED_ALLOW_INITIAL -R "$repo" --env "$signing_env" --body 1
  gh secret list -R "$repo" --env "$signing_env" # names only
  gh variable list -R "$repo" --env "$signing_env"
  printf 'Public fingerprint: %s\n' "$fp"
}
promote(){
  [[ $# == 2 ]] || fail 'Provide exact Maker and CLI stable tags.'
  local maker=$1 cli=$2
  [[ $maker =~ ^v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]*$ && $cli =~ ^siq-pack-v[0-9]{4}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]*$ ]] || fail 'Noncanonical stable tag.'
  route >/dev/null; require_owner; pages_ready; verify_env "$signing_env"; verify_env "$pages_env"
  gh release view "$maker" -R "$repo" --json isDraft,isPrerelease,tagName | jq -e --arg tag "$maker" '.tagName==$tag and (.isDraft|not) and (.isPrerelease|not)' >/dev/null || fail 'Maker release is not published stable.'
  gh release view "$cli" -R Palgogo/SI --json isDraft,isPrerelease,tagName | jq -e --arg tag "$cli" '.tagName==$tag and (.isDraft|not) and (.isPrerelease|not)' >/dev/null || fail 'CLI release is not published stable.'
  # CI independently verifies exact release assets, timestamps, tags, package metadata and checksums before signing.
  gh workflow run signed-package-feed.yml -R "$repo" --ref main -f publish=true -f maker_tag="$maker" -f cli_tag="$cli"
  printf 'Review the exact plan and approve signing in https://github.com/%s/actions/workflows/signed-package-feed.yml\n' "$repo"
  printf 'If the legacy Pages reviewer is still configured, a second approval will be requested.\n'
}
case ${1:-help} in
  preflight) require_owner; gh api "repos/$repo" --jq '{full_name,private,default_branch,has_pages}' ;;
  enforce-https) https_setup ;;
  setup) setup ;;
  create-key) create_key ;;
  upload-key) upload ;;
  promote) shift; promote "$@" ;;
  enable-auto) enable_auto ;;
  help|-h|--help) cat <<'HELP'
Reviewed owner helper (inspect before executing; never run untrusted curl-to-shell):
  bash owner-activate-feed.sh preflight
  bash owner-activate-feed.sh setup       # claim dedicated Pages after owner domain verification
  # DNS: packages CNAME palgogo.github.io, DNS only. Wait for TLS.
  bash owner-activate-feed.sh enforce-https
  bash owner-activate-feed.sh create-key  # interactive, trusted owner machine, offline backup
  bash owner-activate-feed.sh upload-key  # uploads signing subkey only, never primary
  bash owner-activate-feed.sh promote vYYYY.MM.DD.N siq-pack-vYYYY.MM.DD.N
  bash owner-activate-feed.sh enable-auto # after owner removes only Pages reviewer and verifies feed
The owner-approved fixed dedicated HTTPS route must resolve without redirect.
Do not remove or edit the inherited blog domain. No release
creation, DNS mutation, package installation, trust bootstrap, or automatic
approval. Verify signed endpoint and then remove PACKAGE_FEED_ALLOW_INITIAL.
HELP
  ;;
  *) fail 'Unknown action; use help' ;;
esac
