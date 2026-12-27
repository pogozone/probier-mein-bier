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

# Verzeichnisse vollständig überspringen, Symlinks nicht verfolgen.
# Groß-/Kleinschreibung wie beim PowerShell-Skript ignorieren.
find -P "./$project_name" -mindepth 1 \
    \( -type d \( -samefile "$temp_dir" \
        -o -iname '.git' -o -iname '.idea' -o -iname '.vscode' \
        -o -iname 'test-results' -o -iname 'playwright-report' \
        -o -iname 'node_modules' -o -iname 'dist' -o -iname 'build' \
        -o -iname 'coverage' -o -iname '.cache' -o -iname '.next' \
        -o -iname '.turbo' -o -iname '.parcel-cache' -o -iname 'tmp' \
        -o -iname 'backups' \) -prune \) \
    -o \( -type f \
        ! \( -iname '.env*' ! -iname '.env.example' \) \
        ! -iname '.eslintcache' ! -iname '.DS_Store' \
        ! -iname '*.log' ! -iname '*.dump' ! -iname '*.dump.gz' \
        ! -iname '*.archive' ! -iname '*.archive.gz' \
        ! -iname '*.sql' ! -iname '*.sql.gz' ! -iname '*.zip' \
        ! -iname '*.tsbuildinfo' -print0 \) > "$file_list"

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
printf 'Lokale Umgebungsdateien und IDE-Daten wurden ausgeschlossen.\n'
