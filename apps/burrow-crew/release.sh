#!/usr/bin/env bash
set -euo pipefail

state="${XDG_STATE_HOME:-$HOME/.local/state}/burrow-crew"
mkdir -p "$state"
exec 9>"$state/lock"
flock -n 9
candidate=burrow-crew-candidate
play=burrow-crew-play
active() { systemctl --user is-active --quiet "$1"; }
healthy() { curl -fsS --max-time 2 "http://127.0.0.1:$1/health"; }
start() {
  local unit=$1 port=$2 binary=$3
  shift 3
  systemd-run --user --collect --unit="$unit" --property=Restart=on-failure "$binary" "$@" || return 1
  for _ in {1..30}; do
    if active "$unit" && healthy "$port" >/dev/null 2>&1; then return 0; fi
    sleep 0.2
  done
  systemctl --user stop "$unit" || true
  return 1
}

case "${1:-}" in
  stage)
    bun run test
    bun run typecheck
    bun run format
    bun build src/main.ts --compile --outfile "$state/build"
    digest=$(sha256sum "$state/build" | cut -d' ' -f1)
    if [[ -e "$state/$digest" ]] && cmp -s "$state/build" "$state/$digest"; then
      rm "$state/build"
    else
      mv "$state/build" "$state/$digest"
    fi
    if active "$candidate"; then systemctl --user stop "$candidate"; fi
    start "$candidate" 3212 "$state/$digest" --candidate
    ln -sfn "$digest" "$state/staged"
    echo "Test http://localhost:3212 then run bun run promote $digest"
    ;;
  promote)
    digest=$(readlink "$state/staged")
    [[ "$digest" == "${2:-}" && "$digest" =~ ^[a-f0-9]{64}$ ]] || { echo "Specify the staged digest"; exit 1; }
    echo "$digest  $state/$digest" | sha256sum -c -
    active "$candidate"
    healthy 3212 >/dev/null
    pid=$(systemctl --user show "$candidate" --property=MainPID --value)
    [[ "/proc/$pid/exe" -ef "$state/$digest" ]] || { echo "Candidate changed. Stage again."; exit 1; }
    if active "$play"; then
      rooms=$(healthy 3210)
      if [[ "$rooms" != 0 && "${3:-}" != --resume ]]; then
        echo "Rooms open. Wait for a break or append --resume to restart at mine checkpoints."
        exit 1
      fi
      previous=$(readlink "$state/current")
      systemctl --user stop "$play"
    elif [[ -n $(ss -Hlt 'sport = :3210') ]]; then
      echo "Port 3210 belongs to another server. Close it manually between games."
      exit 1
    fi
    if ! start "$play" 3210 "$state/$digest"; then
      if [[ -n "${previous:-}" ]]; then start "$play" 3210 "$state/$previous"; fi
      exit 1
    fi
    ln -sfn "$digest" "$state/current"
    echo "Playing $digest on http://localhost:3210"
    ;;
  *) exit 2 ;;
esac
