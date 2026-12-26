# Para e remove o servidor de atualizacoes do Banana Ani desta conta de usuario.
# Por padrao preserva os dados publicados em server\data (use -PurgeData para apagar).
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File server\uninstall-server.ps1
#   powershell -ExecutionPolicy Bypass -File server\uninstall-server.ps1 -PurgeData
param(
  [string]$DataDir = '',
  [switch]$PurgeData
)
$ErrorActionPreference = 'Stop'
$serverDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $DataDir) { $DataDir = Join-Path $serverDir 'data' }
$DataDir = [IO.Path]::GetFullPath($DataDir)

$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$runName = 'BananaAniUpdateServer'
$hadRun = $false
try {
  $prop = Get-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue
  if ($prop) { $hadRun = $true; Remove-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue }
} catch { }

$pidFile = Join-Path $DataDir 'server.pid'
$stopped = $false
if (Test-Path -LiteralPath $pidFile) {
  $oldPid = 0
  $rawPid = (Get-Content -LiteralPath $pidFile -Raw -ErrorAction SilentlyContinue)
  if ($rawPid -and [int]::TryParse($rawPid.Trim(), [ref]$oldPid) -and $oldPid -gt 0) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $oldPid" -ErrorAction SilentlyContinue
    if ($proc -and $proc.Name -ieq 'node.exe' -and $proc.CommandLine -like '*update-server.mjs*') {
      Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
      $stopped = $true
    }
  }
  Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
}
if ($PurgeData) {
  # Remove apenas dados do proprio servidor (manifesto, releases e logs), nunca o codigo.
  foreach ($name in @('latest.json', 'releases', 'server.log', 'server.log.1')) {
    $target = Join-Path $DataDir $name
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force -ErrorAction SilentlyContinue }
  }
}
Write-Output 'Servidor de atualizacoes do Banana Ani removido do logon.'
Write-Output ("  Inicio automatico removido: {0}" -f $(if ($hadRun) { 'sim' } else { 'nao estava registrado' }))
Write-Output ("  Processo encerrado: {0}" -f $(if ($stopped) { 'sim' } else { 'nenhum em execucao pelo PID registrado' }))
if ($PurgeData) { Write-Output '  Dados publicados apagados (-PurgeData).' }
else { Write-Output ("  Dados preservados em {0}" -f $DataDir) }
