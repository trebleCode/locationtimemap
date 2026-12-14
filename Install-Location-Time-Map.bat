@echo off
setlocal
set "powershellExe=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%powershellExe%" (
  echo Windows PowerShell could not be found. This installer needs Windows PowerShell, which is normally included with Windows.
  pause
  exit /b 1
)

set "installerPath=%~dp0install-locationtimemap.ps1"
if exist "%installerPath%" goto runInstaller

set "nestedInstaller="
for /d %%D in ("%~dp0*") do call :findInstaller "%%~fD"
if "%nestedInstaller%"=="multiple" goto bootstrapInstaller
if defined nestedInstaller set "installerPath=%nestedInstaller%"
if not exist "%installerPath%" goto bootstrapInstaller

:runInstaller
"%powershellExe%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%installerPath%"
set "setupExitCode=%ERRORLEVEL%"
if defined temporaryInstaller del /q "%installerPath%" >nul 2>nul
if not "%setupExitCode%"=="0" (
  echo.
  echo Setup could not finish. Follow the specific message above, then try again.
  pause
)
exit /b %setupExitCode%

:findInstaller
if not exist "%~1\install-locationtimemap.ps1" exit /b
if defined nestedInstaller (
  set "nestedInstaller=multiple"
  exit /b
)
set "nestedInstaller=%~1\install-locationtimemap.ps1"
exit /b

:bootstrapInstaller
echo.
echo Installer files were not found locally. Downloading the current installer from GitHub...
set "installerPath=%TEMP%\LocationTimeMapInstaller-%RANDOM%-%RANDOM%.ps1"
set "LOCATIONTIMEMAP_BOOTSTRAP_PATH=%installerPath%"
"%powershellExe%" -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/trebleCode/locationtimemap/master/install-locationtimemap.ps1' -OutFile $env:LOCATIONTIMEMAP_BOOTSTRAP_PATH } catch { Write-Error ('Unable to download the installer from GitHub. ' + $_.Exception.Message); exit 1 }"
set "downloadExitCode=%ERRORLEVEL%"
set "LOCATIONTIMEMAP_BOOTSTRAP_PATH="
if not "%downloadExitCode%"=="0" goto downloadFailed
if not exist "%installerPath%" goto downloadFailed
set "temporaryInstaller=1"
goto runInstaller

:downloadFailed
if exist "%installerPath%" del /q "%installerPath%" >nul 2>nul
echo.
echo The installer could not be downloaded.
echo Check your internet connection, or download and extract the complete project ZIP before trying again.
pause
exit /b 1
