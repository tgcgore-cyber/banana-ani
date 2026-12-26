# Instala/inicia o servidor de atualizacoes do Banana Ani para o usuario atual (sem admin).
# - Registra a inicializacao automatica no logon em HKCU\...\Run (wscript oculto).
# - Inicia o servidor agora (oculto) e aguarda /health responder.
# - Nao publica nenhum instalador por conta propria; use server/publish.mjs.
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File server\install-server.ps1
#   powershell -ExecutionPolicy Bypass -File server\install-server.ps1 -Port 47820 -NoStart
#   powershell -ExecutionPolicy Bypass -File server\install-server.ps1 -PublicBaseUrl "https://updates.exemplo.com"
param(
  [string]$BindHost = '127.0.0.1',
  [int]$Port = 47820,
  [string]$DataDir = '',
  [string]$PublicBaseUrl = '',
  [string]$NodePath = '',
  [switch]$NoAutostart,
  [switch]$NoStart
)
$ErrorActionPreference = 'Stop'
$serverDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$serverScript = Join-Path $serverDir 'update-server.mjs'
$hiddenLauncher = Join-Path $serverDir 'start-hidden.vbs'
if (-not (Test-Path -LiteralPath $serverScript)) { throw "update-server.mjs nao encontrado em $serverDir" }
if (-not (Test-Path -LiteralPath $hiddenLauncher)) { throw "start-hidden.vbs nao encontrado em $serverDir" }

if (-not $DataDir) { $DataDir = Join-Path $serverDir 'data' }
$DataDir = [IO.Path]::GetFullPath($DataDir)
New-Item -ItemType Directory -Path $DataDir -Force | Out-Null

if (-not $NodePath) {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCmd) { throw 'Node.js nao encontrado no PATH. Instale o Node.js (>= 20) ou informe -NodePath.' }
  $NodePath = $nodeCmd.Source
}
$NodePath = [IO.Path]::GetFullPath($NodePath)
if (-not (Test-Path -LiteralPath $NodePath)) { throw "node.exe nao encontrado em $NodePath" }

# Encerra apenas uma instancia anterior registrada em server.pid (confere o command line).
$pidFile = Join-Path $DataDir 'server.pid'
if (Test-Path -LiteralPath $pidFile) {
  $oldPid = 0
  $rawPid = (Get-Content -LiteralPath $pidFile -Raw -ErrorAction SilentlyContinue)
  if ($rawPid -and [int]::TryParse($rawPid.Trim(), [ref]$oldPid) -and $oldPid -gt 0) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $oldPid" -ErrorAction SilentlyContinue
    if ($proc -and $proc.Name -ieq 'node.exe' -and $proc.CommandLine -like '*update-server.mjs*') {
      Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 350
    }
  }
}

$argString = '//B //NoLogo "{0}" "{1}" "{2}" --host {3} --port {4} --data-dir "{5}"' -f $hiddenLauncher, $NodePath, $serverScript, $BindHost, $Port, $DataDir
if ($PublicBaseUrl) { $argString += ' --public-base-url "{0}"' -f $PublicBaseUrl }
$runValue = 'wscript.exe ' + $argString
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$runName = 'BananaAniUpdateServer'
if ($NoAutostart) {
  Remove-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue
} else {
  New-Item -Path $runKey -Force | Out-Null
  Set-ItemProperty -Path $runKey -Name $runName -Value $runValue
}

if ($NoStart) {
  Write-Output 'Servidor configurado (nao iniciado por causa de -NoStart).'
  if (-not $NoAutostart) { Write-Output "Inicio automatico no logon registrado em HKCU\Software\Microsoft\Windows\CurrentVersion\Run\$runName" }
  exit 0
}

$wscript = Join-Path $env:SystemRoot 'System32\wscript.exe'
Start-Process -FilePath $wscript -ArgumentList $argString -WindowStyle Hidden | Out-Null

$healthHost = $BindHost
if ($healthHost -eq '0.0.0.0' -or $healthHost -eq '::') { $healthHost = '127.0.0.1' }
$healthUrl = 'http://{0}:{1}/health' -f $healthHost, $Port
$health = $null
for ($i = 0; $i -lt 25; $i++) {
  Start-Sleep -Milliseconds 300
  try {
    $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2 -ErrorAction Stop
    if ($health -and $health.ok) { break }
  } catch {
    $health = $null
  }
}
if (-not $health -or -not $health.ok -or $health.service -ne 'banana-ani-update-server') {
  $logFile = Join-Path $DataDir 'server.log'
  if (Test-Path -LiteralPath $logFile) {
    Write-Output 'Ultimas linhas de server.log:'
    Get-Content -LiteralPath $logFile -Tail 20 | ForEach-Object { Write-Output "  $_" }
  }
  throw "O servidor nao respondeu em $healthUrl. Verifique se a porta $Port esta livre e se o Node.js funciona."
}

$pidText = ''
if (Test-Path -LiteralPath $pidFile) { $pidText = (Get-Content -LiteralPath $pidFile -Raw).Trim() }
Write-Output 'Servidor de atualizacoes do Banana Ani ativo.'
Write-Output ("  Health:    {0}" -f $healthUrl)
Write-Output ("  Manifesto: {0}" -f ('http://{0}:{1}/latest.json' -f $healthHost, $Port))
Write-Output ("  Dados:     {0}" -f $DataDir)
if ($pidText) { Write-Output ("  PID:       {0}" -f $pidText) }
if ($health.published) {
  Write-Output ("  Publicado: Banana Ani {0} ({1} bytes) em {2}" -f $health.version, $health.size, $health.publishedAt)
} else {
  Write-Output '  Publicado: nenhuma atualizacao ainda (use server/publish.mjs)'
}
if (-not $NoAutostart) { Write-Output ("  Logon:     HKCU\Software\Microsoft\Windows\CurrentVersion\Run\{0}" -f $runName) }
