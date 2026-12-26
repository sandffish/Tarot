@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ARCANA DESK] 未找到 Node.js。
  echo 请安装 Node.js 18.17 或更高版本：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

if not exist ".env" if exist ".env.example" (
  echo [ARCANA DESK] 提示：可复制 .env.example 为 .env 并填写模型密钥。
)

node server.js %*
if errorlevel 1 pause
