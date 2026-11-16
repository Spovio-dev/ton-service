#!/usr/bin/env sh
# Lance le backend Spovio et l'interface Vite, puis ouvre le navigateur.
# Prerequis : backend/venv et frontend/node_modules installes (voir README.md).
set -eu
cd "$(dirname "$0")"

if [ ! -x "backend/venv/bin/python" ]; then
  echo "[Erreur] Environnement Python absent :" >&2
  echo "  cd backend && python -m venv venv && venv/bin/pip install -r requirements.txt" >&2
  exit 1
fi

if [ ! -d "frontend/node_modules" ]; then
  echo "[Erreur] Dependances du frontend absentes : cd frontend && npm install" >&2
  exit 1
fi

(cd backend && ./venv/bin/python app.py) &
BACKEND=$!
(cd frontend && npm run dev) &
FRONTEND=$!

nettoyer() {
  kill "$BACKEND" "$FRONTEND" 2>/dev/null || true
}
trap nettoyer INT TERM EXIT

sleep 3
if command -v xdg-open >/dev/null 2>&1; then xdg-open http://localhost:5173
elif command -v open >/dev/null 2>&1; then open http://localhost:5173
else echo "Ouvre http://localhost:5173 dans ton navigateur."; fi

wait
