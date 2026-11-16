# Interface Spovio (Vite + React 19)

Interface de l'analyse du service de tennis. Elle parle au backend Flask via le proxy
de développement de Vite (`/api` et `/files` → `http://localhost:5000`).

## Commandes

```bash
npm ci          # installation reproductible (package-lock.json)
npm run dev     # http://localhost:5173
npm run lint    # oxlint
npm run build   # build de production dans dist/
npm run preview # relire le build
```

Le backend doit tourner en parallèle : `cd ../backend && venv\Scripts\python app.py`
(Windows) ou `venv/bin/python app.py` (macOS / Linux).

## Organisation

- `src/App.jsx` — écrans : accueil, envoi des vidéos, analyse, résultat, comparaison.
  La progression arrive en **SSE** (`/api/sessions/<id>/flux`) ; aucune boucle de
  `setInterval`.
- `src/App.css` — thème sombre et charte des 8 étapes.
- `public/` — logo et favicon.

Le détail de l'architecture et des variables d'environnement est dans le
[README principal](../README.md).
