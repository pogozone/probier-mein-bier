#!/usr/bin/env bash
# Erstellt ein Review-ZIP des Verzeichnisses, in dem dieses Skript liegt.
# Verwendung: ./prepare-review.sh [ausgabedatei.zip]

set -euo pipefail

fail() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }

[[ $# -le 1 ]] || fail 'Verwendung: ./prepare-review.sh [ausgabedatei.zip]'
for command in find zip xargs realpath mktemp ln; do
    command -v "$command" >/dev/null 2>&1 || fail "Programm fehlt: $command"
done

# Projektverzeichnis unabhängig vom aktuellen Arbeitsverzeichnis ermitteln.
script_path="$(realpath -- "${BASH_SOURCE[0]}")"
project_root="$(dirname -- "$script_path")"
[[ "$project_root" != / ]] || fail 'Das Wurzelverzeichnis ist kein Projektverzeichnis.'
project_name="$(basename -- "$project_root")"
parent="$(dirname -- "$project_root")"

output_file="${1:-}"
if [[ -z "${output_file//[[:space:]]/}" ]]; then
    output_file="$parent/$project_name-review-$(date +%Y%m%d-%H%M%S).zip"
fi
output_path="$(realpath -ms -- "$output_file")"
output_dir="$(dirname -- "$output_path")"

[[ ! -e "$output_path" && ! -L "$output_path" ]] ||
    fail "Ziel existiert bereits: $output_path"
[[ -d "$output_dir" ]] || fail "Zielverzeichnis existiert nicht: $output_dir"

# Temporäre Dateien im Zielverzeichnis; kein unvollständiges Review-ZIP.
umask 077
temp_dir="$(mktemp -d -- "$output_dir/.prepare-review.XXXXXXXX")"
trap 'rm -rf -- "$temp_dir"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
archive="$temp_dir/review.zip"
file_list="$temp_dir/files"

# Alle Einträge im Archiv beginnen mit dem Projektnamen.
cd -- "$parent"

# Ausschlüsse zentral pflegen. Verzeichnisse werden vollständig übersprungen.
# Namen sind case-insensitive; Symlinks und fremde Dateisysteme werden nicht verfolgt.
exclude_dirs=(
    # Versionsverwaltung, Editor- und lokale Arbeitsdaten
    .git .svn .hg .idea .vscode .history .ssh .aws .gnupg .secrets secrets
    # Installierte Abhängigkeiten und lokale Entwicklungsumgebungen
    node_modules bower_components vendor .venv venv .tox .nox .pnpm-store
    # Build-Artefakte, Testberichte und Caches
    dist build out .output coverage .nyc_output test-results playwright-report
    cache caches .cache .npm .yarn-cache .next .nuxt .turbo .parcel-cache
    .vite .webpack .angular .svelte-kit __pycache__ .pytest_cache
    .mypy_cache .ruff_cache .gradle .dart_tool
    # Laufzeitdaten: keine Benutzerbilder, Dumps oder Datenbankdateien
    uploads upload user-uploads logs log tmp temp .tmp .temp
    backups backup dumps mongo-data mongodb-data db-data database-data
    redis-data .prepare-review.*
)

exclude_files=(
    # Lokale Konfiguration, Schlüssel und IDE-/Betriebssystemdateien
    .git .envrc .DS_Store Thumbs.db desktop.ini .eslintcache
    '*.key' '*.pem' '*.p12' '*.pfx' '*.jks' '*.keystore'
    id_rsa id_ed25519 id_ecdsa
    # Logs, temporäre Dateien und kompilierte Artefakte
    '*.log' '*.log.*' '*.tmp' '*.temp' '*.swp' '*.swo' '*~'
    '*.bak' '*.old' '*.orig' '*.rej' '*.pid' '*.sock'
    '*.pyc' '*.pyo' '*.tsbuildinfo' '.coverage' '.coverage.*'
    # Archive, Datenbankdateien und bekannte Dump-Dateien
    '*.zip' '*.tar' '*.tar.gz' '*.tgz' '*.tar.bz2' '*.tar.xz'
    '*.7z' '*.rar' '*.dump' '*.dump.gz' '*.archive' '*.archive.gz'
    '*.bson' '*.bson.gz' '*.sqlite' '*.sqlite3' '*.db'
    '*.sqlite-wal' '*.sqlite-shm' '*.sqlite-journal'
    '*.sqlite3-wal' '*.sqlite3-shm' '*.sqlite3-journal'
    '*.db-wal' '*.db-shm' '*.db-journal' '*.sql.gz' dump.sql '*.dump.sql' backup.sql
    '*.backup.sql'
)

# find-Ausdrücke als Arrays aufbauen: keine Shell-Wildcard-Expansion.
dir_filter=()
for pattern in "${exclude_dirs[@]}"; do
    dir_filter+=( -o -iname "$pattern" )
done
file_filter=()
for pattern in "${exclude_files[@]}"; do
    file_filter+=( ! -iname "$pattern" )
done

# Absichtlich NICHT ausschließen: data/ (z. B. seed.json),
# Tests, Migrationen (*.sql), Lockfiles, Docker-/Platform-Konfigurationen,
# Dokumentation und .env-Beispieldateien.
find -P "./$project_name" -xdev -mindepth 1 \
    \( -type d \( -samefile "$temp_dir" -o -ipath '*/public/assets' "${dir_filter[@]}" \) -prune \) \
    -o \( -type f \
        ! \( -iname '.env*' ! \( -iname '.env.example' \
            -o -iname '.env.sample' -o -iname '.env.template' \
            -o -iname '.env.*.example' -o -iname '.env.*.sample' \
            -o -iname '.env.*.template' \) \) \
        "${file_filter[@]}" -print0 \) > "$file_list"

# NUL-Trennung erlaubt auch Leerzeichen und Zeilenumbrüche in Dateinamen.
# -nw verhindert zip-interne Wildcard-Auswertung, -MM meldet fehlende Dateien.
unset ZIPOPT
if [[ -s "$file_list" ]]; then
    xargs -0 -r zip -q -nw -y -MM "$archive" -- < "$file_list"
else
    # Gültiges, leeres ZIP-Archiv (End of Central Directory).
    printf 'PK\005\006' > "$archive"
    for ((i=0; i<18; i++)); do printf '\000' >> "$archive"; done
fi

# Atomare Veröffentlichung: Ein bestehendes Ziel wird niemals überschrieben.
ln -T -- "$archive" "$output_path" || fail "Archiv konnte nicht veröffentlicht werden: $output_path"

printf 'Review-Archiv erstellt: %s\n' "$output_path"
printf 'Abhängigkeiten, Build-Artefakte, Caches, Uploads, public/assets, Laufzeitdaten und bekannte lokale Geheimnisdateien wurden ausgeschlossen.\n'
