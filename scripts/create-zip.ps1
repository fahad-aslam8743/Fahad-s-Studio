# PowerShell script to create a clean, comprehensive ZIP archive of JARVIS
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression

$rootDir = "C:\Users\notxf\Downloads\Jarvis"
$destZip1 = "C:\Users\notxf\Downloads\Jarvis\JARVIS_FULL_SOURCE_CODE.zip"
$destZip2 = "C:\Users\notxf\Downloads\JARVIS_FULL_SOURCE_CODE.zip"
$artifactZip = "C:\Users\notxf\.gemini\antigravity\brain\6e388878-8ec9-480f-9583-10887595fbbd\JARVIS_FULL_SOURCE_CODE.zip"

# Remove old zips if they exist
foreach ($z in @($destZip1, $destZip2, $artifactZip)) {
    if (Test-Path $z) {
        Remove-Item -Force $z
    }
}

Write-Host "Collecting JARVIS source files (excluding node_modules, .next, dist, release)..."

$excludePatterns = @(
    "\\node_modules\\",
    "\\\.next\\",
    "\\apps\\ui\\out\\",
    "\\apps\\desktop\\dist\\",
    "\\release\\",
    "\\\.git\\",
    "\\\.turbo\\",
    "\\\.wrangler\\"
)

$files = Get-ChildItem -Path $rootDir -Recurse -File | Where-Object {
    $fullPath = $_.FullName
    $skip = $false
    foreach ($pat in $excludePatterns) {
        if ($fullPath -match $pat) {
            $skip = $true
            break
        }
    }
    if ($_.Name -like "*.zip") {
        $skip = $true
    }
    -not $skip
}

Write-Host "Total files to compress: $($files.Count)"

# Create zip archive in memory / stream
$zipStream = [System.IO.File]::Open($destZip1, [System.IO.FileMode]::Create)
$archive = New-Object System.IO.Compression.ZipArchive($zipStream, [System.IO.Compression.ZipArchiveMode]::Create)

foreach ($file in $files) {
    $relativePath = $file.FullName.Substring($rootDir.Length + 1).Replace("\", "/")
    # Add entry
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $relativePath, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
}

$archive.Dispose()
$zipStream.Dispose()

Write-Host "Created primary zip: $destZip1 ($((Get-Item $destZip1).Length) bytes)"

# Copy to user's Downloads root and Artifact directory
Copy-Item -Path $destZip1 -Destination $destZip2 -Force
Copy-Item -Path $destZip1 -Destination $artifactZip -Force

Write-Host "Copied zip to:"
Write-Host " 1. $destZip1"
Write-Host " 2. $destZip2"
Write-Host " 3. $artifactZip"
