#!/usr/bin/env bash
# No network or Docker daemon required: test retry/fallback/exit behavior.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/docker" <<'STUB'
#!/usr/bin/env bash
set -eu
[ "$1" = pull ]
printf '%s\n' "$2" >> "$PULL_LOG"
case "$PULL_SCENARIO" in
  primary) exit 0 ;;
  retry) [ "$(wc -l < "$PULL_LOG")" -ge 2 ]; exit ;;
  fallback) [ "$2" = docker.io/zaproxy/zap-stable:latest ]; exit ;;
  failure) exit 1 ;;
esac
STUB
printf '#!/bin/sh\nexit 0\n' > "$tmp/sleep"
chmod +x "$tmp/docker" "$tmp/sleep"
export PATH="$tmp:$PATH" PULL_LOG="$tmp/pulls"
run_case() {
  : > "$PULL_LOG"
  export PULL_SCENARIO="$1"
  result=$(bash scripts/pull-zap-image.sh 2>"$tmp/errors")
  [ "$result" = "$2" ]
  [ "$(wc -l < "$PULL_LOG")" -eq "$3" ]
  echo "PASS: $1"
}
run_case primary ghcr.io/zaproxy/zaproxy:stable 1
run_case retry ghcr.io/zaproxy/zaproxy:stable 2
run_case fallback docker.io/zaproxy/zap-stable:latest 4
: > "$PULL_LOG"
export PULL_SCENARIO=failure
if result=$(bash scripts/pull-zap-image.sh 2>"$tmp/errors"); then
  echo "Expected failure when both registries are unavailable" >&2
  exit 1
fi
[ -z "$result" ]
[ "$(wc -l < "$PULL_LOG")" -eq 6 ]
grep -q 'scan not executed' "$tmp/errors"
echo 'PASS: both registries unavailable (non-zero exit)'
