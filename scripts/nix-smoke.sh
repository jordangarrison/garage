#!/usr/bin/env bash
set -euo pipefail

nix flake show --no-write-lock-file
nix develop --no-write-lock-file --command bun --version
out=$(nix build .#hub --no-write-lock-file --no-link --print-out-paths)

smoke_dir=$(mktemp -d)
hub_pid=
cleanup() {
  if [[ -n "$hub_pid" ]]; then
    kill "$hub_pid" 2>/dev/null || true
    wait "$hub_pid" 2>/dev/null || true
  fi
  rm -rf "$smoke_dir"
}
trap cleanup EXIT

port=${HUB_SMOKE_PORT:-3099}
(
  cd "$smoke_dir"
  exec env -i HOST=127.0.0.1 PORT="$port" DATABASE_PATH="$smoke_dir/hub.sqlite" \
    HUB_DEMO_MODE=true HUB_WEB_DIST="$out/web/dist" "$(command -v bun)" "$out/server/main.js"
) >"$smoke_dir/hub.log" 2>&1 &
hub_pid=$!

url="http://127.0.0.1:$port"
if ! curl -fsS --retry 5 --retry-connrefused --retry-delay 1 --max-time 2 "$url/api/hub/health" -o /dev/null ||
   ! kill -0 "$hub_pid" ||
   ! curl -fsS --max-time 2 "$url/" -o "$smoke_dir/index.html" ||
   ! cmp "$out/web/dist/index.html" "$smoke_dir/index.html"; then
  cat "$smoke_dir/hub.log" >&2
  exit 1
fi
printf 'Packaged Hub serves health and the built PWA\n'
