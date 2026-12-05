param(
    [switch]$Setup,
    [switch]$NoBrowser,
    [ValidateRange(1024, 65535)][int]$Port = 8765
)

$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $KiesisPython = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
    $KiesisVerifiedPython = Join-Path $PSScriptRoot '.venv314\Scripts\python.exe'
    if (Test-Path -LiteralPath $KiesisVerifiedPython) {
        $KiesisPython = $KiesisVerifiedPython
    }
    if ($Setup) {
        Get-Command uv -ErrorAction Stop | Out-Null
        Get-Command npm.cmd -ErrorAction Stop | Out-Null
        if (-not (Test-Path -LiteralPath $KiesisPython)) {
            uv --cache-dir .uv-cache venv --python 3.14 .venv
            if ($LASTEXITCODE -ne 0) { throw 'Could not create the KIESIS Python environment.' }
        }
        uv --cache-dir .uv-cache pip install --python $KiesisPython -r requirements.txt
        if ($LASTEXITCODE -ne 0) { throw 'Could not install the KIESIS Python dependencies.' }
        npm.cmd ci --cache .npm-cache --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw 'Could not install the KIESIS frontend dependencies.' }
        npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'Could not build the KIESIS interface.' }
    }
    if (-not (Test-Path -LiteralPath $KiesisPython) -or -not (Test-Path -LiteralPath 'dist/index.html')) {
        throw 'Run .\Start-KIESIS.ps1 -Setup for the first launch.'
    }
    $KiesisArguments = @('-m', 'backend', '--port', $Port)
    if (-not $NoBrowser) { $KiesisArguments += '--open' }
    & $KiesisPython @KiesisArguments
} finally {
    Pop-Location
}
