#!/usr/bin/env bash
# Dedicated synthetic browser harness; only isolated loopback, no external interfaces.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
test "${GITHUB_REF:-}" = refs/heads/r5-w5-identity-only
chrome="$(command -v google-chrome || command -v chromium)"
test -x "$chrome"
exec sudo unshare --net -- bash -euo pipefail -c '
  ip link set lo up
  test "$(ls /sys/class/net | sort | paste -sd ,)" = lo
  test -z "$(ip route show default)"
  exec runuser -u "$1" -- env -i PATH="$2" HOME="$3" CI=true node tests/r5-revocation-candidate/admin-browser-test.mjs "$4"
' _ "$(id -un)" "$PATH" "$HOME" "$chrome"
