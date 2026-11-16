@echo off
REM Lance le backend Spovio et l'interface Vite dans deux fenetres, puis ouvre le navigateur.
REM Prerequis : backend\venv et frontend\node_modules installes (voir README.md).
setlocal
cd /d "%~dp0"

if not exist "backend\venv\Scripts\python.exe" (
  echo [Erreur] Environnement Python absent.
  echo   cd backend
  echo   python -m venv venv
  echo   venv\Scripts\pip install -r requirements.txt
  pause
  exit /b 1
)

if not exist "frontend\node_modules" (
  echo [Erreur] Dependances du frontend absentes.
  echo   cd frontend
  echo   npm install
  pause
  exit /b 1
)

start "Spovio backend" /D "%~dp0backend" cmd /k venv\Scripts\python app.py
start "Spovio frontend" /D "%~dp0frontend" cmd /k npm run dev
timeout /t 4 /nobreak >nul
start "" http://localhost:5173
