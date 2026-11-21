@echo off
cd /d "%~dp0"
echo =============================================
echo  HRB FUEL v0.1 - LOCAL DEVELOPMENT
 echo =============================================
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum tersedia. Install Node.js LTS terlebih dahulu.
  pause
  exit /b 1
)
if not exist .env.local (
  copy .env.example .env.local >nul
  echo.
  echo File .env.local baru dibuat.
  echo Buka .env.local dengan Notepad dan isi VITE_SUPABASE_PUBLISHABLE_KEY.
  echo Simpan lalu jalankan file ini sekali lagi.
  pause
  exit /b 0
)
if not exist node_modules (
  echo Menginstal dependensi...
  call npm install
  if errorlevel 1 (
    echo npm install gagal. Periksa koneksi internet.
    pause
    exit /b 1
  )
)
echo.
echo Buka alamat yang tertera di bawah, biasanya http://localhost:5173
call npm run dev
pause
