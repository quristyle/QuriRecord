@echo off
setlocal EnableExtensions EnableDelayedExpansion

REM ---------------------------------------------------------------------------
REM QuriRecord - development launcher
REM Starts the Vite + Electron dev server (npm run dev) from this folder.
REM Extra arguments are forwarded to vite, e.g.  devrun.bat --port 5190
REM ---------------------------------------------------------------------------

REM Use UTF-8 so Korean / non-ASCII console output is not mojibake
chcp 65001 >nul

REM Always run from the folder that contains this script
cd /d "%~dp0"

REM --- Requirement: Node.js on PATH -----------------------------------------
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH.
  echo         Install Node.js from https://nodejs.org and open a new terminal.
  echo.
  pause
  exit /b 1
)

REM --- Requirement: dependencies installed ----------------------------------
if not exist "node_modules" (
  echo [ERROR] node_modules is missing.
  echo         Run "npm install" in this folder first, then retry.
  echo.
  pause
  exit /b 1
)

REM --- Collect pass-through arguments; detect a user supplied --port ---------
set "EXTRA_ARGS=%*"
set "USER_PORT="
if defined EXTRA_ARGS (
  echo(!EXTRA_ARGS!|findstr /i /c:"--port" >nul 2>&1
  if not errorlevel 1 set "USER_PORT=1"
)

REM --- Pick a free port unless the user asked for a specific one -------------
set "PORT_ARG="
if defined USER_PORT (
  echo [INFO] Using the --port value given on the command line.
) else (
  set "PORTS_TMP=%TEMP%\qurirecord-ports-%RANDOM%.txt"
  netstat -ano -p TCP > "!PORTS_TMP!" 2>nul
  set "FREE_PORT="
  for /L %%P in (5173,1,5185) do (
    if not defined FREE_PORT (
      findstr /r /c:":%%P .*LISTENING" "!PORTS_TMP!" >nul 2>&1
      if errorlevel 1 set "FREE_PORT=%%P"
    )
  )
  if exist "!PORTS_TMP!" erase "!PORTS_TMP!" >nul 2>&1
  if not defined FREE_PORT (
    echo [ERROR] No free port available in the range 5173-5185.
    echo         Close whatever is holding those ports, or pass one yourself:
    echo             devrun.bat --port 5190
    echo.
    pause
    exit /b 1
  )
  if "!FREE_PORT!"=="5173" (
    echo [INFO] Port 5173 is free - using the default Vite port 5173.
  ) else (
    echo [INFO] Port 5173 is in use - falling back to port !FREE_PORT!.
  )
  set "PORT_ARG=--port !FREE_PORT!"
)

REM --- Launch the dev server -------------------------------------------------
echo [INFO] Starting QuriRecord dev server (Vite + Electron)...
echo.
call npm run dev -- %PORT_ARG% %EXTRA_ARGS%
set "EXIT_CODE=%ERRORLEVEL%"

REM --- Keep the window open only when something went wrong -------------------
if not "%EXIT_CODE%"=="0" (
  echo.
  echo [ERROR] Dev server exited with code %EXIT_CODE%.
  pause
)
endlocal & exit /b %EXIT_CODE%
