# Spovio — Analyse vidéo du service de tennis

Spovio décompose un **service de tennis** filmé en vidéo et en mesure les points clés,
image par image, à partir de l'estimation de pose du joueur.

À partir d'une ou plusieurs vidéos, l'application :

- découpe le service en **8 étapes** et mesure les angles à chaque étape ;
- repère **automatiquement plusieurs services** dans une même vidéo et les analyse un par un ;
- gère **deux caméras** (vue gauche / droite) du même service et vérifie qu'il s'agit bien
  de la même série ;
- produit une **vidéo annotée** (avec pause de 3 s à chaque étape) et des courbes ;
- génère un **bilan PDF** comparé aux références du Top 100 ATP ;
- permet de **comparer plusieurs joueurs** à même angle de vue ;
- **signale** ce qui n'est pas fiable (joueur trop loin, bras mal suivi) plutôt que d'inventer
  des chiffres.

---

## Pile technique

| | |
|---|---|
| **Backend** | Python (Flask), MediaPipe BlazePose, OpenCV, NumPy/SciPy, ReportLab, ffmpeg |
| **Frontend** | Vite + React 19 |

---

## Prérequis

- **Python 3.11+** (testé sur 3.13)
- **Node.js 18+** (pour le frontend)
- Connexion internet au **premier lancement** : le modèle de pose MediaPipe (~30 Mo) se
  télécharge automatiquement dans `~/.cache/tennis_ftt/`.

---

## Installation

### 1. Backend

```bash
cd backend
python -m venv venv
venv\Scripts\pip install -r requirements.txt     # Windows
# venv/bin/pip install -r requirements.txt       # macOS / Linux
```

### 2. Frontend

```bash
cd frontend
npm install
```

---

## Lancer l'application

Ouvre **deux terminaux**.

**Terminal 1 — backend** (API sur http://localhost:5000) :

```bash
cd backend
venv\Scripts\python app.py
```

**Terminal 2 — frontend** (interface sur http://localhost:5173) :

```bash
cd frontend
npm run dev
```

Puis ouvre **http://localhost:5173** dans ton navigateur. Le frontend redirige
automatiquement les appels `/api` et `/files` vers le backend.

---

## Structure du projet

```
tennis_ftt/
├── backend/
│   ├── app.py            # serveur Flask + points d'entrée de l'API
│   ├── pipeline.py       # cœur : lecture vidéo, pose, repérage des services, mesures
│   ├── rapport.py        # génération du bilan PDF (références ATP)
│   ├── requirements.txt  # dépendances Python
│   └── data/             # séances analysées (créé à l'usage, non versionné)
└── frontend/
    ├── src/              # interface React
    └── public/           # logo, favicon, assets
```

---

## Réglages utiles (variables d'environnement, backend)

| Variable | Défaut | Rôle |
|---|---|---|
| `SPOVIO_MODELE` | `full` | Modèle de pose : `lite` (rapide), `full`, `heavy` (plus précis, ~2× plus lent) |

Exemple : `SPOVIO_MODELE=heavy venv\Scripts\python app.py`

---

## Conseils de prise de vue

Pour des mesures fiables, filme le joueur **suffisamment grand dans l'image** (de près),
plutôt **de côté** que de dos. Un joueur trop petit (caméra trop loin) rend les angles du
bras peu fiables — l'application les signale alors comme « à écarter ».
