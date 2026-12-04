#!/usr/bin/env bash
# Run from any city worktree in the SF workspace. The browser slot is released
# before the geometry audit takes the CPU lock.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
WS=$(dirname "$ROOT")
stage=$(mktemp -d /tmp/opencode/sf-overhead.XXXXXXXX)
trap 'rm -f "$stage"/overhead-{light,full}.bin{,.gz}; rmdir "$stage"' EXIT
"$WS/scripts/capped.sh" 10 "$WS/scripts/gpu_slot.sh" timeout --kill-after=10s 300s "$WS/.venv/bin/python" -B "$ROOT/tools/build-overhead.py" --output-dir "$stage"
"$WS/scripts/capped.sh" 6 flock -w 3600 /tmp/opencode/sf-cpu.lock env NODE_OPTIONS=--max-old-space-size=2048 SF_OVERHEAD_STAGE="$stage" "$WS/.tools/node/bin/node" --test "$ROOT/tests/overhead-acceptance.test.mjs"
python3 -B "$ROOT/tools/build-overhead.py" --output-dir "$stage" --check
for file in "$stage"/overhead-{light,full}.bin{,.gz}; do
  cp "$file" "$ROOT/data/$(basename "$file")"
done
