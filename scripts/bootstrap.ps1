# ReservaFacil - preparacion local. Se puede ejecutar mas de una vez.
$ErrorActionPreference = 'Continue'
Set-Location (Join-Path $PSScriptRoot '..')

function Stop-WithHelp([string]$Message) {
    Write-Host "`nDETENIDO: $Message" -ForegroundColor Red
    exit 1
}

function Invoke-Checked([string]$Label, [scriptblock]$Command) {
    Write-Host "`n== $Label" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) { Stop-WithHelp "$Label ha fallado." }
}

$missing = @('node', 'git', 'docker', 'supabase') |
    Where-Object { -not (Get-Command $_ -ErrorAction SilentlyContinue) }
if ($missing) { Stop-WithHelp "Falta instalar: $($missing -join ', ')" }

Write-Host "Node $(node -v) | $(git --version) | Supabase $(supabase --version)"

cmd /c "docker info >nul 2>&1"
if ($LASTEXITCODE -ne 0) { Stop-WithHelp 'Docker no responde. Abre Docker Desktop y repite.' }

if (-not (git config user.name) -or -not (git config user.email)) {
    Stop-WithHelp 'Configura git user.name y user.email y repite.'
}

if (-not (Test-Path '.git')) {
    Invoke-Checked 'Git init' { git init -b main }
}

if (-not (Test-Path 'supabase/config.toml')) {
    Invoke-Checked 'Supabase init' { supabase init }
}

cmd /c "git rev-parse --verify HEAD >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
    Invoke-Checked 'Git add' { git add -A }
    Invoke-Checked 'Primer commit' {
        git commit -m 'chore: estructura inicial de ReservaFacil' `
            -m 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>' `
            -m 'Claude-Session: https://claude.ai/code/session_01VGhuGHFYvvAvGNZzMPgbuG'
    }
}

Invoke-Checked 'Supabase start' { supabase start }

Write-Host "`n== Generando .env.local solo con claves locales" -ForegroundColor Cyan
node scripts/write-env-local.mjs
if ($LASTEXITCODE -ne 0) { Stop-WithHelp 'No se pudo generar .env.local.' }

$ignored = git check-ignore .env.local
if ($LASTEXITCODE -ne 0 -or -not $ignored) { Stop-WithHelp '.env.local no esta ignorado por Git.' }

Write-Host "`nLISTO: entorno local preparado." -ForegroundColor Green
