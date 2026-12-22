#!/usr/bin/env bash
# Disposable CI only. Fail closed; local loopback inside a fresh network namespace.
set -euo pipefail
trap 'echo "Browser runner preflight failed at line $LINENO" >&2' ERR
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
case "${GITHUB_EVENT_NAME:-}:${GITHUB_REF:-}:${GITHUB_BASE_REF:-}" in
  push:refs/heads/r5-w5-identity-only:|push:refs/heads/feature/v4-consolidated:|pull_request:refs/pull/*/merge:feature/v4-consolidated) ;;
  *) echo "Unexpected offline CI ref/event" >&2; exit 1 ;;
esac
mode="${1:-iframe}"
case "$mode" in iframe|tabs|sdk|w04|w08) ;; *) echo "Invalid fixture mode" >&2; exit 1;; esac
chrome=""
for candidate in google-chrome google-chrome-stable chromium chromium-browser; do
  if resolved="$(command -v "$candidate")" && test -x "$resolved"; then
    chrome="$resolved"
    break
  fi
done
if test -z "$chrome"; then echo "Required installed Chrome/Chromium not found" >&2; exit 1; fi
chrome="$(realpath "$chrome")"
test -x "$chrome"
echo "Browser executable: $chrome"
sha256sum "$chrome"
# Record the actual installed package and executable bytes, not a claimed upstream attestation.
if test -x "$(dirname "$chrome")/chrome"; then
  sha256sum "$(dirname "$chrome")/chrome"
fi
if command -v dpkg-query >/dev/null; then
  dpkg-query -W -f='${Package} ${Version} ${Architecture}\n' google-chrome-stable chromium 2>/dev/null || true
fi
# /sys/class/net can reflect the original mounted sysfs, not the new netns.
# ip obtains its link/route data from the current namespace via netlink.
echo "Creating fresh isolated browser network namespace"
exec sudo unshare --net -- bash -euo pipefail -c '
  trap '"'"'echo "Browser namespace preflight failed at line $LINENO" >&2'"'"' ERR
  ip link set lo up
  links="$(ip -o link show)"
  echo "Isolated interface inventory: $links"
  test "$(printf "%s\n" "$links" | cut -d: -f2 | xargs)" = lo
  routes4="$(ip -4 route show default)"
  routes6="$(ip -6 route show default)"
  test -z "$routes4"
  test -z "$routes6"
  echo "PASS isolated loopback only; no IPv4 or IPv6 default route"
  script=tests/r5-revocation-candidate/admin-browser-test.mjs
  if test "$5" = w04; then script=tests/w04/staging-admin-browser-smoke.mjs; fi
  if test "$5" = w08; then script=tests/w08/storefront-browser.mjs; fi
  exec runuser -u "$1" -- env -i PATH="$2" HOME="$3" CI=true node "$script" "$4" "$5"
' _ "$(id -un)" "$PATH" "$HOME" "$chrome" "$mode"
