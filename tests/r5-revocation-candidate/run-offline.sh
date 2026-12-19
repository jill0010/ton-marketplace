#!/usr/bin/env bash
# GitHub-hosted disposable CI only. Fail closed if network namespace creation fails.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
case "${GITHUB_EVENT_NAME:-}:${GITHUB_REF:-}:${GITHUB_BASE_REF:-}" in
  push:refs/heads/r5-w5-identity-only:|push:refs/heads/feature/v4-consolidated:|pull_request:refs/pull/*/merge:feature/v4-consolidated) ;;
  *) echo "Unexpected offline CI ref/event" >&2; exit 1 ;;
esac
test "$#" -gt 0
case "$1" in node|npm|deno|acton) ;; *) echo "Unexpected executable" >&2; exit 1;; esac
# No inherited secrets, proxy or cloud configuration; runtime has no network interface.
# Drop back to the ordinary runner account before running repository code.
exec sudo unshare --net -- runuser -u "$(id -un)" -- env -i PATH="$PATH" HOME="$HOME" CI=true "$@"
