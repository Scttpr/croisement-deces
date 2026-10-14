<#
.SYNOPSIS
  Construit un fichier unique des décès INSEE (format à largeur fixe d'origine, compressé en gzip)
  à partir du jeu de données data.gouv.fr, pour l'utiliser dans « Croisement deces.html » (fichier local).
  Lancé par « Mettre a jour les deces.cmd ». Équivalent Windows de build-deces-file.sh, sans dépendance
  (Windows PowerShell 5.1 ou PowerShell 7).

.DESCRIPTION
  Pour chaque année : le fichier annuel s'il existe, sinon les trimestriels puis les mensuels
  postérieurs au dernier trimestre (pas de doublons). Les fichiers dont l'URL ne correspond pas
  au titre sont écartés (data.gouv a déjà servi deces-2025-m09.txt sous le titre deces-2026-m09.txt).
  Les fichiers téléchargés restent en cache : une relance ne récupère que les nouveaux fichiers.

.EXAMPLE
  .\mise-a-jour.ps1
  .\mise-a-jour.ps1 -From 2000 -Cache D:\deces-cache -Out D:\deces.txt.gz
#>
param(
  [int]$From = 1970,
  [string]$Cache = '.\deces-cache',
  [string]$Out = ''
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # la barre de progression ralentit fortement Invoke-WebRequest en 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$api = 'https://www.data.gouv.fr/api/1/datasets/fichier-des-personnes-decedees/'
$curl = Get-Command curl.exe -ErrorAction SilentlyContinue   # livré avec Windows 10 1803 et suivants

function Get-Url([string]$url, [string]$path) {
  if ($curl) {
    & $curl.Source -fsSL --compressed --retry 3 -o $path $url
    if ($LASTEXITCODE -ne 0) { throw "échec du téléchargement de $url (curl $LASTEXITCODE)" }
  } else {
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $path
  }
}

function Copy-Gzip([string]$src, [string]$dest, [System.IO.Compression.CompressionLevel]$level) {
  $in = [IO.File]::OpenRead($src)
  $out = [IO.File]::Create($dest)
  $gz = New-Object IO.Compression.GZipStream($out, $level)
  try { $in.CopyTo($gz, 1MB) } finally { $gz.Dispose(); $out.Dispose(); $in.Dispose() }
}

New-Item -ItemType Directory -Force -Path $Cache | Out-Null
$Cache = (Resolve-Path $Cache).Path

Write-Host 'Lecture du catalogue data.gouv.fr…'
$catalog = Invoke-RestMethod -UseBasicParsing -Uri $api

$files = foreach ($r in $catalog.resources) {
  if ($r.title -notmatch '^deces-(\d{4})(?:-([mt])(\d{1,2}))?\.txt$') { continue }
  $urlName = [Uri]::UnescapeDataString(($r.url -split '/')[-1])
  if ($urlName -ne $r.title) { Write-Warning "ignoré : $($r.title) (l'URL pointe vers $urlName)"; continue }
  [pscustomobject]@{
    Title = $r.title; Url = $r.url; Size = [int64]$(if ($r.filesize) { $r.filesize } else { 0 })
    Year = [int]$Matches[1]; Kind = $(if ($Matches[2]) { $Matches[2] } else { 'y' })
    N = $(if ($Matches[3]) { [int]$Matches[3] } else { 0 })
  }
}

$selection = @()
foreach ($year in ($files | Where-Object Year -ge $From | Select-Object -ExpandProperty Year -Unique | Sort-Object)) {
  $fy = @($files | Where-Object Year -eq $year)
  $annual = $fy | Where-Object Kind -eq 'y' | Select-Object -First 1
  if ($annual) { $selection += $annual; continue }
  $quarters = @($fy | Where-Object Kind -eq 't' | Sort-Object N)
  $lastQ = if ($quarters.Count) { $quarters[-1].N } else { 0 }
  $selection += $quarters
  $selection += @($fy | Where-Object { $_.Kind -eq 'm' -and $_.N -gt 3 * $lastQ } | Sort-Object N)
}
if (-not $selection.Count) { throw 'aucun fichier sélectionné' }

$total = ($selection | Measure-Object Size -Sum).Sum
if (-not $Out) { $Out = "deces-$From-$($selection[-1].Year).txt.gz" }
Write-Host ("{0} fichiers sélectionnés ({1:N2} Go décompressés)." -f $selection.Count, ($total / 1e9))

$i = 0
foreach ($f in $selection) {
  $i++
  $cached = Join-Path $Cache "$($f.Title).gz"
  $sizeFile = "$cached.size"
  if ((Test-Path $cached) -and (Test-Path $sizeFile) -and ((Get-Content $sizeFile -Raw).Trim() -eq "$($f.Size)")) { continue }
  Write-Host ("[{0}/{1}] {2}" -f $i, $selection.Count, $f.Title)
  $tmp = Join-Path $Cache "$($f.Title).part"
  Get-Url $f.Url $tmp
  $got = (Get-Item $tmp).Length
  if ($f.Size -and $got -ne $f.Size) { Write-Warning "$($f.Title) : $got octets reçus, $($f.Size) annoncés par data.gouv.fr" }
  Copy-Gzip $tmp "$cached.tmp" ([IO.Compression.CompressionLevel]::Fastest)
  Move-Item -Force "$cached.tmp" $cached
  Set-Content -Path $sizeFile -Value $f.Size -Encoding ASCII
  Remove-Item $tmp
}

# retire du cache les fichiers remplacés (mensuels devenus trimestriels ou annuels…)
$keep = $selection | ForEach-Object { "$($_.Title).gz" }
Get-ChildItem -Path $Cache -Filter '*.gz' | Where-Object { $keep -notcontains $_.Name } | ForEach-Object {
  Remove-Item $_.FullName, "$($_.FullName).size" -ErrorAction SilentlyContinue
}

# un seul flux gzip : DecompressionStream (navigateur) refuse les gzip multi-membres
Write-Host "Assemblage de $Out…"
$outPath = if ([IO.Path]::IsPathRooted($Out)) { $Out } else { [IO.Path]::GetFullPath((Join-Path (Get-Location).ProviderPath $Out)) }
$outStream = [IO.File]::Create("$outPath.tmp")
$gzOut = New-Object IO.Compression.GZipStream($outStream, [IO.Compression.CompressionLevel]::Optimal)
$bytes = [int64]0
try {
  foreach ($f in $selection) {
    $in = [IO.File]::OpenRead((Join-Path $Cache "$($f.Title).gz"))
    $gzIn = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
    try { $gzIn.CopyTo($gzOut, 1MB); $bytes += $f.Size } finally { $gzIn.Dispose(); $in.Dispose() }
  }
} finally { $gzOut.Dispose(); $outStream.Dispose() }
Move-Item -Force "$outPath.tmp" $outPath
Write-Host ("Terminé : {0} ({1:N0} Mo, {2:N2} Go de décès décompressés)." -f $Out, ((Get-Item $outPath).Length / 1MB), ($bytes / 1e9))
