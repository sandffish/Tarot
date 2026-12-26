param(
  [int]$Port = 4173,
  [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw '未找到 Node.js。请安装 Node.js 18.17 或更高版本：https://nodejs.org/'
}

$arguments = @('server.js', '--port', "$Port")
if ($NoOpen) { $arguments += '--no-open' }
& node @arguments
exit $LASTEXITCODE
