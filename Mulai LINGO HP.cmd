@echo off
setlocal EnableExtensions
chcp 65001 >nul
title LINGO - Jalankan untuk HP (Wi-Fi Lokal HTTPS)

set "DRY_RUN=0"
set "NO_PAUSE=0"
if /i "%~1"=="--dry-run" set "DRY_RUN=1"
if /i "%~2"=="--dry-run" set "DRY_RUN=1"
if /i "%~1"=="--no-pause" set "NO_PAUSE=1"
if /i "%~2"=="--no-pause" set "NO_PAUSE=1"

set "PROJECT_DIR=%~dp0"
if "%PROJECT_DIR:~-1%"=="\" set "PROJECT_DIR=%PROJECT_DIR:~0,-1%"

pushd "%PROJECT_DIR%" >nul 2>&1
if errorlevel 1 (
  echo.
  echo [GAGAL] Tidak dapat membuka folder proyek LINGO:
  echo   "%PROJECT_DIR%"
  echo Pastikan folder proyek dapat diakses lalu coba lagi.
  set "EXIT_CODE=1"
  goto :finish
)

echo.
echo ============================================================
echo   LINGO - Peluncur Mode HP / Wi-Fi Lokal (HTTPS)
echo ============================================================
echo   Menyiapkan pemeriksaan awal di:
echo   "%PROJECT_DIR%"

where node >nul 2>&1
if errorlevel 1 (
  echo.
  echo [PERLU DIPASANG] Node.js belum ditemukan di komputer ini.
  echo   1. Unduh Node.js versi 22 LTS dari https://nodejs.org
  echo   2. Pasang seperti biasa lalu buka ulang "Mulai LINGO HP.cmd".
  echo   Catatan: Peluncur ini tidak mengunduh atau mengubah sistem otomatis.
  set "EXIT_CODE=1"
  goto :finish
)

where npm >nul 2>&1
if errorlevel 1 (
  echo.
  echo [PERLU DIPASANG] Perintah npm belum ditemukan.
  echo   Pastikan Node.js 22+ terpasang lengkap beserta npm, lalu coba lagi.
  set "EXIT_CODE=1"
  goto :finish
)

if not exist "%PROJECT_DIR%\tools\launcher-check.mjs" (
  echo.
  echo [GAGAL] Berkas "%PROJECT_DIR%\tools\launcher-check.mjs" tidak ditemukan.
  echo   Jangan memindahkan "Mulai LINGO HP.cmd" ke luar folder proyek LINGO.
  echo   Jika ingin pintasan di Desktop, gunakan "Create shortcut".
  set "EXIT_CODE=1"
  goto :finish
)

if "%DRY_RUN%"=="1" goto :dry_run

node "%PROJECT_DIR%\tools\launcher-check.mjs" --mode=lan
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" goto :finish
goto :start_server

:dry_run
node "%PROJECT_DIR%\tools\launcher-check.mjs" --mode=lan --dry-run
set "EXIT_CODE=%ERRORLEVEL%"
goto :finish

:start_server

set "LINGO_PORT=%PORT%"
if "%LINGO_PORT%"=="" set "LINGO_PORT=8787"

echo Menjalankan: npm run lan
echo (Browser tidak dibuka otomatis. Buka alamat https://... yang tampil di HP.)
echo (Peluncur tidak membuka firewall dan tidak memasang sertifikat ke sistem.)
echo (Tekan Ctrl+C untuk berhenti setelah selesai.)
echo.

call npm run lan
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if "%EXIT_CODE%"=="0" (
  echo [INFO] Server LINGO mode HP telah dihentikan dengan aman.
) else (
  echo [PERHATIAN] Server LINGO mode HP berhenti dengan kode %EXIT_CODE%.
  echo   Periksa pesan di atas. Jika port %LINGO_PORT% dipakai jendela lain,
  echo   tutup jendela LINGO yang lama terlebih dahulu.
)

:finish
popd >nul 2>&1
if "%NO_PAUSE%"=="0" (
  echo.
  echo Tekan tombol apa saja untuk menutup jendela ini...
  pause >nul
)
endlocal & exit /b %EXIT_CODE%
