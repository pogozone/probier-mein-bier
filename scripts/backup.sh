#!/usr/bin/env bash
# Run only on an isolated/paused PMB instance; read DB credentials from a private mongodump YAML config.
set -euo pipefail
umask 077
: "${MONGO_TOOLS_CONFIG:?Pfad zur privaten MongoDB-Tools-Konfiguration}"
: "${MONGODB_DB:?Datenbankname}"
: "${UPLOADS_DIR:?Hostpfad zum Upload-Verzeichnis}"
: "${BACKUP_DIR:?Separates Sicherungsverzeichnis}"
: "${GPG_RECIPIENT:?Fingerabdruck des Backup-Schlüssels}"
[[ "${PMB_WRITES_STOPPED:-}" == YES ]] || { echo "App-Schreibzugriffe zuerst vollständig anhalten (PMB_WRITES_STOPPED=YES)." >&2; exit 1; }
[[ "$MONGODB_DB" =~ ^[a-zA-Z0-9_-]{1,63}$ && -f "$MONGO_TOOLS_CONFIG" && -d "$UPLOADS_DIR" ]] || exit 1
[[ "$(stat -c %a "$MONGO_TOOLS_CONFIG")" =~ ^(400|600)$ ]] || { echo "Mongo-Konfigurationsdatei muss Modus 400/600 haben." >&2; exit 1; }
for bin in mongodump tar gpg sha256sum realpath; do command -v "$bin" >/dev/null; done
mkdir -p "$BACKUP_DIR"
backup_path="$(realpath "$BACKUP_DIR")"; uploads_path="$(realpath "$UPLOADS_DIR")"
[[ "$backup_path/" != "$uploads_path/"* ]] || { echo "Backups dürfen nicht im Upload-Verzeichnis liegen." >&2; exit 1; }
temp="$(mktemp -d "$backup_path/.pmb-backup.XXXXXXXX")"
trap 'rm -rf -- "$temp"' EXIT
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="pmb-${stamp}.tar.gpg"
mongodump --config="$MONGO_TOOLS_CONFIG" --db="$MONGODB_DB" --archive="$temp/database.archive.gz" --gzip
tar --create --gzip --file="$temp/uploads.tar.gz" --directory="$uploads_path" .
(cd "$temp"; sha256sum database.archive.gz uploads.tar.gz > SHA256SUMS)
tar -C "$temp" -cf - database.archive.gz uploads.tar.gz SHA256SUMS | gpg --batch --encrypt --recipient "$GPG_RECIPIENT" --output "$temp/$file"
mv --no-clobber "$temp/$file" "$backup_path/$file"
test ! -e "$temp/$file"
(cd "$backup_path"; sha256sum "$file" > "$file.sha256")
printf '%s\n' "$file"
