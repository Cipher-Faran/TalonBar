@echo off
REM ---------------------------------------------------------------------------
REM TalonBar - one-click Windows build
REM Requirements: Node.js 20+, Rust (MSVC toolchain), Visual Studio Build Tools
REM Run this file from the project folder on a Windows PC.
REM ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0"

echo [1/3] Installing frontend packages...
call npm install
if errorlevel 1 goto :fail

echo [2/3] Building TalonBar and the NSIS installer...
call npm run tauri build
if errorlevel 1 goto :fail

echo [3/3] Done. Look for the installer here:
echo     src-tauri\target\release\bundle\nsis\
echo The portable app exe is here:
echo     src-tauri\target\release\talonbar.exe
pause
exit /b 0

:fail
echo.
echo Build failed. Read the error above.
pause
exit /b 1
