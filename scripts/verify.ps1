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
    & $Exe @ArgList
    if ($LASTEXITCODE -eq 0) { Add-Result $Stage 'PASS' '' }
    else { Add-Result $Stage 'FAIL' "codigo $LASTEXITCODE" }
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
    $textFiles = $tracked | Where-Object { $_ -match '\.(md|ts|tsx|js|mjs|cjs|json|sql|toml|ya?ml|ps1|sh|txt)$|^\.env\.example$' }
    foreach ($f in $textFiles) {
        if ((Test-Path $f) -and (Select-String -Path $f -Pattern $secretPattern -Quiet)) {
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

foreach ($s in @('lint', 'typecheck', 'test:unit', 'test:integration', 'test:e2e')) {
    if ($Fast -and $s -eq 'test:e2e') { Add-Result $s 'SKIP' '-Fast'; continue }
    if (-not $hasPackage) { Add-Result $s 'PENDING' 'falta package.json (T-01)'; continue }
    if (-not $scripts.ContainsKey($s)) { Add-Result $s 'PENDING' "falta el script npm '$s' (T-01)"; continue }
    if ($s -eq 'test:integration') {
        # La BD va antes de las pruebas de integracion.
        $hasDbTests = (Test-Path 'supabase/tests') -and @(Get-ChildItem 'supabase/tests' -Filter '*.sql' -Recurse).Count -gt 0
        if ($hasDbTests) {
            Invoke-Stage 'db lint' 'supabase' @('db', 'lint', '--fail-on', 'warning')
            Invoke-Stage 'db test (pgTAP)' 'supabase' @('test', 'db')
        } else {
            Add-Result 'db' 'PENDING' 'sin pruebas en supabase/tests (T-01/T-02)'
        }
    }
    Invoke-Stage $s 'npm' @('run', $s, '--silent')
}

# --- resumen ---------------------------------------------------------------
Write-Host "`n== Resumen" -ForegroundColor Cyan
$results | Format-Table -AutoSize | Out-String | Write-Host

if ($results | Where-Object { $_.Status -eq 'FAIL' }) { exit 1 }
if ($results | Where-Object { $_.Status -eq 'PENDING' }) {
    Write-Host 'Hay etapas PENDING: la verificacion no esta completa.' -ForegroundColor Yellow
    exit 2
}
Write-Host 'Verificacion completa en verde.' -ForegroundColor Green
exit 0
