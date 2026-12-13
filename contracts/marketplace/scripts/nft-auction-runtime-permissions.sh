#!/usr/bin/env bash
# Share only root-owned installed npm packages, not the checkout, secrets or state.
# No symlink traversal and no write access for runtime users.
auction_share_npm_runtime() {
  local deps="$1"
  [[ "$(id -u)" == 0 && "$deps" == /* && -d "$deps" && ! -L "$deps" ]] || return 1
  [[ -z "$(find -P "$deps" ! -uid 0 -print -quit)" ]] || {
    echo "Unexpected non-root npm dependency owner; stop" >&2; return 1;
  }
  [[ -z "$(find -P "$deps" ! -type d ! -type f ! -type l -print -quit)" ]] || return 1
  find -P "$deps" -type d -exec chmod a+rx,go-w {} +
  find -P "$deps" -type f -exec chmod a+r,go-w {} +
}
