#!/usr/bin/env bash
# stdout contains only the successfully pulled, official image reference.
set -euo pipefail

for image in ghcr.io/zaproxy/zaproxy:stable docker.io/zaproxy/zap-stable:latest; do
  for attempt in 1 2 3; do
    echo "ZAP pull: $image (attempt $attempt/3)" >&2
    if docker pull "$image" >&2; then
      printf '%s\n' "$image"
      exit 0
    fi
    if [ "$attempt" -lt 3 ]; then sleep "$((attempt * 5))"; fi
  done
done
echo "::error::ZAP image could not be pulled from either official registry; scan not executed." >&2
exit 1
