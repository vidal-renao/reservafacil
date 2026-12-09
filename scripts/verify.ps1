# ReservaFacil - verificacion completa. Compatible con Windows PowerShell 5.1 y pwsh 7.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify.ps1 [-Fast] [-CI]
# Salida: 0 todo verde, 1 algun fallo, 2 etapas pendientes (harness sin instalar).
param(
    [switch]$Fast,
    [switch]$CI
)

$ErrorActionPreference = 'Continue'
Set-Location (Join-Path $PSScriptRoot '..')

$results = New-Object System.Collections.ArrayList

function Add-Result([string]$Stage, [string]$Status, [string]$Detail) {
    [void]$results.Add([pscustomobject]@{ Stage = $Stage; Status = $Status; Detail = $Detail })
    $color = switch ($Status) { 'PASS' { 'Green' } 'FAIL' { 'Red' } default { 'Yellow' } }
    Write-Host ("[{0}] {1} {2}" -f $Status, $Stage, $Detail) -ForegroundColor $color
}

function Invoke-Stage([string]$Stage, [string]$Exe, [string[]]$ArgList) {
    Write-Host "`n== $Stage" -ForegroundColor Cyan
    if (-not (Get-Command $Exe -ErrorAction SilentlyContinue)) {
        Add-Result $Stage 'FAIL' "no se encuentra '$Exe' en el PATH"
        return
    }
    $global:LASTEXITCODE = $null
    & $Exe @ArgList
    # Una etapa solo es PASS si el programa se ejecuto y devolvio 0 explicitamente.
    if ($null -ne $LASTEXITCODE -and $LASTEXITCODE -eq 0) { Add-Result $Stage 'PASS' '' }
    else { Add-Result $Stage 'FAIL' "codigo '$LASTEXITCODE'" }
}

# --- hygiene: siempre se ejecuta -------------------------------------------
Write-Host "`n== hygiene" -ForegroundColor Cyan
$tracked = @(git ls-files)
if ($LASTEXITCODE -ne 0) {
    Add-Result 'hygiene' 'FAIL' 'git ls-files no responde'
} else {
    $problems = @()

    $envFiles = $tracked | Where-Object { ($_ -split '/')[-1] -like '.env*' -and $_ -ne '.env.example' }
    if ($envFiles) { $problems += "archivos .env versionados: $($envFiles -join ', ')" }

    $secretPattern = 'sb_secret_[A-Za-z0-9_-]{10,}|eyJhbGciOiJIUzI1NiIs[A-Za-z0-9._-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'
    $textFiles = $tracked | Where-Object { $_ -match '\.(md|ts|tsx|js|mjs|cjs|json|sql|toml|ya?ml|ps1|sh|txt|log)$|^\.env\.example$' }
    foreach ($f in $textFiles) {
        if ((Test-Path -LiteralPath $f) -and (Select-String -LiteralPath $f -Pattern $secretPattern -Quiet)) {
            $problems += "posible secreto en $f"
        }
    }

    $spec = 'specs/001-reservafacil-v1.md'
    if (-not (Test-Path $spec) -or -not (Select-String -Path $spec -Pattern '^\*\*Estado:\*\* Approved' -Quiet)) {
        $problems += "$spec no esta en estado Approved"
    }

    if ($problems) { Add-Result 'hygiene' 'FAIL' ($problems -join '; ') }
    else { Add-Result 'hygiene' 'PASS' '' }
}

# --- etapas que dependen del harness (T-01) ---------------------------------
$hasPackage = Test-Path 'package.json'
$scripts = @{}
if ($hasPackage) {
    try {
        $pkg = Get-Content 'package.json' -Raw | ConvertFrom-Json
        if ($pkg.scripts) { $pkg.scripts.PSObject.Properties | ForEach-Object { $scripts[$_.Name] = $true } }
    } catch {
        Add-Result 'package.json' 'FAIL' 'no es JSON valido'
    }
}

if ($CI -and $Fast) {
    Write-Host 'DETENIDO: -CI y -Fast no se pueden combinar (en CI no se omite ninguna etapa).' -ForegroundColor Red
    exit 1
}

function Test-NpmScript([string]$Name, [string]$Stage) {
    if (-not $hasPackage) { Add-Result $Stage 'PENDING' 'falta package.json (T-01)'; return $false }
    if (-not $scripts.ContainsKey($Name)) { Add-Result $Stage 'PENDING' "falta el script npm '$Name' (T-01)"; return $false }
    return $true
}

foreach ($s in @('lint', 'typecheck', 'test:unit')) {
    if (Test-NpmScript $s $s) { Invoke-Stage $s 'npm' @('run', $s, '--silent') }
}

# Base de datos: aplica las migraciones pendientes, lint de esquema y pruebas pgTAP.
# Sin pruebas .sql la etapa queda PENDING.
$hasDbTests = (Test-Path 'supabase/tests') -and @(Get-ChildItem 'supabase/tests' -Filter '*.sql' -Recurse).Count -gt 0
if ($hasDbTests) {
    if (Test-Path 'supabase/migrations') { Invoke-Stage 'db migrate' 'supabase' @('migration', 'up') }
    Invoke-Stage 'db lint' 'supabase' @('db', 'lint', '--fail-on', 'warning')
    Invoke-Stage 'db test (pgTAP)' 'supabase' @('test', 'db')
} else {
    Add-Result 'db' 'PENDING' 'sin pruebas .sql en supabase/tests'
}

# Integracion: falla (no se omite) si Supabase local no responde.
if (Test-NpmScript 'test:integration' 'test:integration') { Invoke-Stage 'test:integration' 'npm' @('run', 'test:integration', '--silent') }

# Compila y arranca la app en el puerto de Playwright. Devuelve el proceso, o $null (con la etapa en FAIL).
# Un puerto ocupado es un fallo: reutilizar ese servidor probaria otro codigo.
function Start-E2eServer {
    $port = 3100
    $busy = "el puerto $port ya esta ocupado; para ese servidor y repite"
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        Add-Result 'test:e2e' 'FAIL' $busy
        return $null
    }
    $previousAppUrl = $env:APP_URL
    $env:APP_URL = "http://localhost:$port"
    try {
        Write-Host "`n== servidor E2E" -ForegroundColor Cyan
        & npm run build --silent | Out-Host
        if ($LASTEXITCODE -ne 0) { Add-Result 'test:e2e' 'FAIL' 'la compilacion fallo'; return $null }
        # La compilacion tarda: otro proceso puede haber ocupado el puerto entretanto.
        if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
            Add-Result 'test:e2e' 'FAIL' $busy
            return $null
        }
        $process = Start-Process -FilePath 'node' -ArgumentList 'node_modules/next/dist/bin/next', 'start', '--port', "$port" -PassThru -WindowStyle Hidden `
            -RedirectStandardOutput '.next/e2e-server.log' -RedirectStandardError '.next/e2e-server.err.log'
        foreach ($attempt in 1..60) {
            if ($process.HasExited) { break }
            try {
                Invoke-WebRequest "http://localhost:$port/de" -UseBasicParsing -TimeoutSec 5 | Out-Null
                # Quien responde tiene que ser NUESTRO servidor (o un hijo suyo), no uno ajeno en el mismo puerto.
                $owners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $_.OwningProcess })
                $ours = @($process.Id) + @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($process.Id)" | ForEach-Object { $_.ProcessId })
                if (-not $process.HasExited -and @($owners | Where-Object { $ours -contains $_ }).Count -gt 0) { return $process }
                Start-Sleep -Seconds 1
            } catch { Start-Sleep -Seconds 1 }
        }
        if (-not $process.HasExited) { & taskkill /PID $process.Id /T /F 2>&1 | Out-Null }
        Add-Result 'test:e2e' 'FAIL' 'el servidor no respondio'
        return $null
    } finally {
        $env:APP_URL = $previousAppUrl
    }
}

if ($Fast) { Add-Result 'test:e2e' 'SKIP' '-Fast'; Add-Result 'build-secrets' 'SKIP' '-Fast' }
elseif (Test-NpmScript 'test:e2e' 'test:e2e') {
    # En local el servidor se compila y arranca aparte: cuando lo arrancaba Playwright, Node caia al azar en Windows.
    # En CI lo sigue arrancando Playwright (reuseExistingServer es false alli).
    $server = $null
    $serverReady = $true
    if (-not $CI) { $server = Start-E2eServer; $serverReady = $null -ne $server }
    try {
        if ($serverReady) { Invoke-Stage 'test:e2e' 'npm' @('run', 'test:e2e', '--silent') }
    } finally {
        if ($server) { & taskkill /PID $server.Id /T /F 2>&1 | Out-Null }
    }
    # Constitucion 5: ningun secreto de .env.local en el codigo que llega al navegador. Sin compilacion en esta
    # ejecucion no se analiza un .next antiguo.
    if ($serverReady) { Invoke-Stage 'build-secrets' 'node' @('scripts/check-build-secrets.ts') }
    else { Add-Result 'build-secrets' 'FAIL' 'sin compilacion en esta ejecucion' }
}

# --- resumen ---------------------------------------------------------------
Write-Host "`n== Resumen" -ForegroundColor Cyan
$results | Format-Table -AutoSize | Out-String | Write-Host

if ($results | Where-Object { $_.Status -eq 'FAIL' }) { exit 1 }
if ($results | Where-Object { $_.Status -eq 'PENDING' }) {
    Write-Host 'Hay etapas PENDING: la verificacion no esta completa.' -ForegroundColor Yellow
    exit 2
}
if ($results | Where-Object { $_.Status -eq 'SKIP' }) {
    Write-Host 'Verificacion parcial (-Fast): se omitio alguna etapa.' -ForegroundColor Yellow
    exit 0
}
Write-Host 'Verificacion completa en verde.' -ForegroundColor Green
exit 0
