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
  Les décès faisant l'objet d'une opposition RGPD (fichier des oppositions de data.gouv.fr) sont retirés.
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
$hostRe = '^https://([a-z0-9-]+\.)*data\.gouv\.fr/'   # seules les ressources hébergées sur data.gouv.fr sont téléchargées
$curl = Get-Command curl.exe -ErrorAction SilentlyContinue   # livré avec Windows 10 1803 et suivants

# Recopie des lignes INSEE en retirant les décès frappés d'opposition. En C# : une boucle PowerShell sur
# des dizaines de millions de lignes prendrait des heures. Les octets sont recopiés tels quels, et une ligne
# coupée entre deux fichiers est recollée, exactement comme le fait awk dans build-deces-file.sh.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

public class DecesFiltre {
  static readonly Encoding Latin1 = Encoding.GetEncoding(28591);
  readonly HashSet<string> exclues;
  readonly Stream dest;
  readonly MemoryStream ligne = new MemoryStream();
  public long Retirees;

  public DecesFiltre(HashSet<string> exclues, Stream dest) { this.exclues = exclues; this.dest = dest; }

  // date de décès | code du lieu de décès | n° d'acte sans espaces ni zéros initiaux
  public static string Cle(string date, string code, string acte) {
    return date + "|" + code.Replace(" ", "") + "|" + acte.Replace(" ", "").TrimStart('0');
  }

  static string Champ(byte[] b, int len, int start, int count) {
    if (start >= len) return "";
    return Latin1.GetString(b, start, Math.Min(count, len - start));
  }

  void Ecrire() {
    byte[] b = ligne.GetBuffer();
    int n = (int)ligne.Length;
    int len = (n > 0 && b[n - 1] == 10) ? n - 1 : n;   // sans le saut de ligne final
    if (exclues.Count > 0 && exclues.Contains(Cle(Champ(b, len, 154, 8), Champ(b, len, 162, 5), Champ(b, len, 167, 9)))) {
      Retirees++;
    } else {
      dest.Write(b, 0, len);
      dest.WriteByte(10);
    }
    ligne.SetLength(0);
  }

  public void Copier(Stream src) {
    byte[] buf = new byte[1 << 20];
    int n;
    while ((n = src.Read(buf, 0, buf.Length)) > 0) {
      int debut = 0;
      for (int i = 0; i < n; i++) {
        if (buf[i] != 10) continue;
        ligne.Write(buf, debut, i - debut + 1);
        Ecrire();
        debut = i + 1;
      }
      ligne.Write(buf, debut, n - debut);
    }
  }

  public void Terminer() { if (ligne.Length > 0) Ecrire(); }
}
'@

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
  $m = $Matches
  if ($r.url -notmatch $hostRe) { Write-Warning "ignoré : $($r.title) (hébergé hors de data.gouv.fr)"; continue }
  $urlName = [Uri]::UnescapeDataString(($r.url -split '/')[-1])
  if ($urlName -ne $r.title) { Write-Warning "ignoré : $($r.title) (l'URL pointe vers $urlName)"; continue }
  [pscustomobject]@{
    Title = $r.title; Url = $r.url; Size = [int64]$(if ($r.filesize) { $r.filesize } else { 0 })
    Year = [int]$m[1]; Kind = $(if ($m[2]) { $m[2] } else { 'y' })
    N = $(if ($m[3]) { [int]$m[3] } else { 0 })
  }
}
# fichier des oppositions RGPD : le premier listé, s'il est hébergé sur data.gouv.fr
$oppositionUrl = $catalog.resources | Where-Object { $_.title -match 'opposition' -and $_.url -match $hostRe } |
  Select-Object -First 1 -ExpandProperty url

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
  $urlFile = "$cached.url"
  $sizeFile = "$cached.size"
  # l'URL change à chaque republication (elle contient la date de mise en ligne) : c'est elle qui valide le cache
  if (Test-Path $cached) {
    if (Test-Path $urlFile) {
      if ((Get-Content $urlFile -Raw).Trim() -eq $f.Url) { continue }
    } elseif ((Test-Path $sizeFile) -and ((Get-Content $sizeFile -Raw).Trim() -eq "$($f.Size)")) {
      # cache d'une version précédente du script, validé par la taille : on enregistre désormais l'URL
      Set-Content -Path $urlFile -Value $f.Url -Encoding ASCII
      Remove-Item $sizeFile
      continue
    }
  }
  Write-Host ("[{0}/{1}] {2}" -f $i, $selection.Count, $f.Title)
  $tmp = Join-Path $Cache "$($f.Title).part"
  Get-Url $f.Url $tmp
  $got = (Get-Item $tmp).Length
  if ($f.Size -and $got -ne $f.Size) { Write-Warning "$($f.Title) : $got octets reçus, $($f.Size) annoncés par data.gouv.fr" }
  Copy-Gzip $tmp "$cached.tmp" ([IO.Compression.CompressionLevel]::Fastest)
  Move-Item -Force "$cached.tmp" $cached
  Set-Content -Path $urlFile -Value $f.Url -Encoding ASCII
  Remove-Item $tmp
  Remove-Item $sizeFile -ErrorAction SilentlyContinue
}

# retire du cache les fichiers remplacés (mensuels devenus trimestriels ou annuels…)
$keep = $selection | ForEach-Object { "$($_.Title).gz" }
Get-ChildItem -Path $Cache -Filter '*.gz' | Where-Object { $keep -notcontains $_.Name } | ForEach-Object {
  Remove-Item $_.FullName, "$($_.FullName).url", "$($_.FullName).size" -ErrorAction SilentlyContinue
}

# oppositions RGPD : téléchargées à chaque mise à jour (quelques dizaines de Ko)
$exclues = New-Object 'System.Collections.Generic.HashSet[string]'
$oppositionPath = Join-Path $Cache 'oppositions.csv'
if (-not $oppositionUrl) {
  Write-Warning 'fichier des oppositions absent du catalogue, aucune exclusion appliquée'
} else {
  try {
    Get-Url $oppositionUrl $oppositionPath
    foreach ($l in [IO.File]::ReadAllLines($oppositionPath)) {
      $c = $l.Split(';')
      if ($c.Count -ge 3 -and $c[0] -match '^\d{8}$') { [void]$exclues.Add([DecesFiltre]::Cle($c[0], $c[1], $c[2])) }
    }
  } catch {
    Write-Warning "fichier des oppositions indisponible, aucune exclusion appliquée ($($_.Exception.Message))"
  }
}

# Un seul flux gzip : DecompressionStream (navigateur) refuse les gzip multi-membres.
Write-Host "Assemblage de $Out…"
$outPath = if ([IO.Path]::IsPathRooted($Out)) { $Out } else { [IO.Path]::GetFullPath((Join-Path (Get-Location).ProviderPath $Out)) }
$outStream = [IO.File]::Create("$outPath.tmp")
$gzOut = New-Object IO.Compression.GZipStream($outStream, [IO.Compression.CompressionLevel]::Optimal)
$filtre = New-Object DecesFiltre($exclues, $gzOut)
$bytes = [int64]0
try {
  foreach ($f in $selection) {
    $in = [IO.File]::OpenRead((Join-Path $Cache "$($f.Title).gz"))
    $gzIn = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
    try { $filtre.Copier($gzIn); $bytes += $f.Size } finally { $gzIn.Dispose(); $in.Dispose() }
  }
  $filtre.Terminer()
} finally { $gzOut.Dispose(); $outStream.Dispose() }
Move-Item -Force "$outPath.tmp" $outPath
Write-Host ("Terminé : {0} ({1:N0} Mo, {2:N2} Go de décès décompressés, {3} retiré(s) pour opposition RGPD)." -f $Out, ((Get-Item $outPath).Length / 1MB), ($bytes / 1e9), $filtre.Retirees)
