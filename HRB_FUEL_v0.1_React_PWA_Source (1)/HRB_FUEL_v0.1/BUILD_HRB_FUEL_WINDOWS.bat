@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
call npm run build
if errorlevel 1 (
  echo Build gagal. Lihat pesan error di atas.
) else (
  echo Build berhasil. Folder dist siap untuk hosting.
)
pause
