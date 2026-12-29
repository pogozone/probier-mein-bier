#!/usr/bin/env bash
# Exit != 0 is an alarm signal, not a notification transport.
set -euo pipefail
: "${PUBLIC_URL:?Öffentliche URL setzen}"
url="${PUBLIC_URL%/}"
for endpoint in live ready; do
  curl --silent --show-error --fail --max-time 8 --output /dev/null "$url/health/$endpoint"
done
if [[ -n "${UPLOADS_DIR:-}" ]]; then
  available="$(df -Pk "$UPLOADS_DIR" | awk 'END {print $4}')"
  [[ "$available" =~ ^[0-9]+$ && "$available" -ge 102400 ]] || { echo 'Upload-Speicher knapp' >&2; exit 1; }
fi
if [[ -n "${BACKUP_DIR:-}" ]]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f -name 'pmb-*.tar.gpg' -mmin -1440 -print -quit | grep -q . || { echo 'Kein aktuelles Backup' >&2; exit 1; }
fi
echo 'PMB-Probe OK'
