@echo off
setlocal EnableExtensions
set "LINGO_ENTRY=%~dp0server\src\index.mjs"
set "LINGO_DRY_RUN=0"
if /i "%~1"=="--dry-run" set "LINGO_DRY_RUN=1"
rem Only match the background launch with this project's absolute entry point.
powershell.exe -NoLogo -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop'; $quote=[char]34; $found=$false;" ^
  "foreach ($app in (Get-CimInstance Win32_Process -Filter 'Name=''node.exe''')) {" ^
  "  if (-not $app.ExecutablePath) { continue };" ^
  "  $expected=[string]$quote+$app.ExecutablePath+$quote+' '+$quote+$env:LINGO_ENTRY+$quote;" ^
  "  if ($app.CommandLine.Trim() -ne $expected) { continue };" ^
  "  $process=Get-Process -Id $app.ProcessId -ErrorAction SilentlyContinue;" ^
  "  if (-not $process -or [Math]::Abs(($process.StartTime - $app.CreationDate).TotalMilliseconds) -gt 1) { continue };" ^
  "  $found=$true; if ($env:LINGO_DRY_RUN -eq '1') { Write-Host 'LINGO aktif di latar belakang.' $process.Id; continue };" ^
  "  Stop-Process -InputObject $process; Write-Host 'LINGO di latar belakang sudah berhenti.'" ^
  "}; if (-not $found) { Write-Host 'LINGO tidak berjalan di latar belakang. Jika ada jendela peluncur, tekan Ctrl+C di sana.' }"
set "RESULT=%ERRORLEVEL%"
if /i not "%~2"=="--no-pause" pause
exit /b %RESULT%
