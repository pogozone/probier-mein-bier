# Erstellt ein Review-ZIP des Verzeichnisses, in dem dieses Skript liegt.
# Verwendung: .\prepare-review.ps1 [ausgabedatei.zip]

param([string] $OutputFile)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression

$projectRoot = [System.IO.Path]::GetFullPath($PSScriptRoot)
$projectName = [System.IO.Path]::GetFileName($projectRoot.TrimEnd([char[]]@('\', '/')))
if ([string]::IsNullOrWhiteSpace($OutputFile)) {
    $parent = [System.IO.Directory]::GetParent($projectRoot).FullName
    $OutputFile = [System.IO.Path]::Combine($parent, ('{0}-review-{1}.zip' -f $projectName, (Get-Date -Format 'yyyyMMdd-HHmmss')))
}
$outputPath = [System.IO.Path]::GetFullPath($OutputFile)
if ([System.IO.File]::Exists($outputPath) -or [System.IO.Directory]::Exists($outputPath)) {
    throw "Ziel existiert bereits: $outputPath"
}

$excludedDirs = @('.git', '.idea', '.vscode', 'test-results', 'playwright-report', 'node_modules', 'dist', 'build', 'coverage', '.cache', '.next', '.turbo', '.parcel-cache', 'tmp', 'backups')
$excludedNames = @('.env', '.eslintcache', '.DS_Store')
$excludedSuffixes = @('.log', '.dump', '.dump.gz', '.archive', '.archive.gz', '.sql', '.sql.gz', '.zip', '.tsbuildinfo')

function Skip-File([string] $name) {
    if ($name -like '.env*' -and $name -ne '.env.example') { return $true }
    if ($excludedNames -contains $name) { return $true }
    foreach ($suffix in $excludedSuffixes) {
        if ($name.EndsWith($suffix, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    }
    return $false
}

function Add-Directory([System.IO.Compression.ZipArchive] $archive, [string] $directory, [string] $entryPrefix) {
    foreach ($entry in [System.IO.Directory]::EnumerateFileSystemEntries($directory)) {
        $attributes = [System.IO.File]::GetAttributes($entry)
        if (($attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
        $name = [System.IO.Path]::GetFileName($entry)
        if (($attributes -band [System.IO.FileAttributes]::Directory) -ne 0) {
            if ($excludedDirs -contains $name) { continue }
            Add-Directory $archive $entry ($entryPrefix + $name + '/')
        } elseif (-not (Skip-File $name)) {
            $zipEntry = $archive.CreateEntry($entryPrefix + $name, [System.IO.Compression.CompressionLevel]::Optimal)
            $inputStream = [System.IO.File]::OpenRead($entry)
            try {
                $zipStream = $zipEntry.Open()
                try { $inputStream.CopyTo($zipStream) }
                finally { $zipStream.Dispose() }
            } finally { $inputStream.Dispose() }
        }
    }
}

$outputDirectory = [System.IO.Path]::GetDirectoryName($outputPath)
if (-not [System.IO.Directory]::Exists($outputDirectory)) {
    throw "Zielverzeichnis existiert nicht: $outputDirectory"
}

$stream = $null
try {
    $stream = [System.IO.File]::Open($outputPath, [System.IO.FileMode]::CreateNew)
    $archive = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create, $true)
    try { Add-Directory $archive $projectRoot ($projectName + '/') }
    finally { $archive.Dispose() }
} catch {
    if ($null -ne $stream) { $stream.Dispose(); [System.IO.File]::Delete($outputPath) }
    throw
} finally {
    if ($null -ne $stream) { $stream.Dispose() }
}

Write-Host "Review-Archiv erstellt: $outputPath"
Write-Host 'Lokale Umgebungsdateien und IDE-Daten wurden ausgeschlossen.'
