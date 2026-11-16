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

Tout est calculé **en local** : les vidéos et les mesures ne quittent pas la machine.

---

## Pile technique

| | |
|---|---|
| **Backend** | Python (Flask), MediaPipe BlazePose, OpenCV, NumPy/SciPy, ReportLab, ffmpeg |
| **Frontend** | Vite + React 19 |
| **Tests** | pytest + ruff (backend), oxlint + build Vite (frontend) |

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
npm ci
```

---

## Lancer l'application

### Raccourci (deux fenêtres + navigateur)

- **Windows** : double-clique sur `lancer.bat`
- **macOS / Linux** : `./lancer.sh`

### À la main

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
│   ├── app.py              # serveur Flask, API, SSE de progression, stockage des séances
│   ├── pipeline.py         # cœur : lecture vidéo, pose, repérage des services, mesures
│   ├── rapport.py          # génération du bilan PDF (références ATP)
│   ├── constantes.py       # les 8 étapes (français / anglais), partagées
│   ├── requirements.txt    # dépendances d'exécution
│   ├── requirements-dev.txt # + pytest et ruff
│   ├── requirements-test.txt # sous-ensemble utilisé par la CI
│   ├── tests/              # pytest : API, pipeline, rapport
│   └── data/               # séances analysées (créé à l'usage, non versionné)
├── frontend/
│   ├── src/                # interface React
│   └── public/             # logo, favicon, assets
├── .github/workflows/ci.yml # lint + tests + build à chaque envoi
├── pyproject.toml          # configuration pytest et ruff
└── lancer.bat / lancer.sh  # lancement en un geste
```

---

## Tests et qualité

Depuis la **racine** du projet :

```bash
pip install -r backend/requirements-dev.txt

python -m pytest          # tests API, pipeline et PDF, sans vidéo réelle
python -m ruff check backend

cd frontend
npm run lint
npm run build
```

Les tests n'ont besoin ni de MediaPipe, ni de matplotlib, ni de ffmpeg : le pipeline
les importe seulement dans les fonctions qui les utilisent. La CI (`.github/workflows/ci.yml`)
rejoue exactement ces commandes.

---

## API (résumé)

| Méthode | Chemin | Rôle |
|---|---|---|
| `GET` | `/api/ping` | test de vie |
| `GET` | `/api/sessions` | historique (résumés) |
| `POST` | `/api/sessions` | créer une analyse (`multipart` : `videos`, `taille_cm`, `labels`, `crops`, `debuts`, `fins`, `mode`, `nom`) |
| `GET` | `/api/sessions/<id>` | détail complet (avec `resultat.json`) |
| `GET` | `/api/sessions/<id>/flux` | progression en **SSE** (une ligne par changement) |
| `POST` | `/api/services` | repérer les services d'une vidéo, sans analyser |
| `POST` | `/api/comparer` | deux vidéos = même série ? |
| `GET` | `/api/sessions/<id>/<vue>/bilan.pdf` | bilan PDF |
| `DELETE` | `/api/sessions/<id>` ou `/<id>/<vue>` | supprimer |
| `GET` | `/files/<id>/<vue>/<fichier>` | vidéos, images, courbes (`?dl=1` pour télécharger) |

Une analyse lourde à la fois est exécutée (sémaphore) ; les lectures d'état passent par
un instantané, donc consulter une séance pendant son calcul ne peut pas la faire échouer.

---

## Réglages utiles (variables d'environnement, backend)

| Variable | Défaut | Rôle |
|---|---|---|
| `SPOVIO_MODELE` | `full` | Modèle de pose : `lite` (rapide), `full`, `heavy` (plus précis, ~2× plus lent) |
| `SPOVIO_CIBLE_FPS` | `60` | Cadence maximale d'analyse (les vidéos plus rapides sont sous-échantillonnées) |
| `SPOVIO_MODE_VIDEO` | `0` | `0` coupe le suivi temporel MediaPipe (mode image, plus robuste aux coupures) |
| `SPOVIO_AVANT_FRAPPE` / `SPOVIO_APRES_FRAPPE` | `0.6` / `0.4` | Secondes gardées autour du contact lors du cadrage automatique |
| `SPOVIO_HAUTEUR_MAX` | `1080` | Hauteur maximale des images analysées (une 4K est réduite) |
| `SPOVIO_VIDEO_ETAPES` | `1` | `0` n'écrit pas la seconde vidéo avec les arrêts de 3 s |
| `SPOVIO_DATA` | `backend/data` | Dossier des séances (tests, disque externe) |
| `SPOVIO_ORIGINES` | `http://localhost:5173,http://127.0.0.1:5173` | Origines autorisées à appeler l'API (CORS) |
| `SPOVIO_MAX_UPLOAD_MO` | `2048` | Taille maximale d'un envoi (Mo) |
| `SPOVIO_MAX_FICHIERS` | `4` | Nombre maximal de vidéos par séance |
| `SPOVIO_DUREE_MAX_S` | `1800` | Durée maximale d'une vidéo (s) |
| `SPOVIO_HOTE` / `SPOVIO_PORT` | `127.0.0.1` / `5000` | Adresse d'écoute du serveur |
| `SPOVIO_DEBUG` | `0` | `1` active le mode debug Flask (jamais en production) |

Exemple : `SPOVIO_MODELE=heavy venv\Scripts\python app.py`

---

## Données

Chaque séance vit dans `backend/data/<id>/` : `meta.json` (état, étiquettes, coupes),
une sous-vidéo par vue, `resultat.json` (mesures, JSON strict, sans NaN), les images des
8 étapes, les vidéos annotées, `courbes.png` et `bilan.pdf`.

Plusieurs services extraits d'un même enregistrement **partagent le fichier vidéo**
(liens physiques quand le système le permet), au lieu d'en garder une copie par service.
Supprimer une séance efface tout son dossier.

---

## Conseils de prise de vue

Pour des mesures fiables, filme le joueur **suffisamment grand dans l'image** (de près),
plutôt **de côté** que de dos. Un joueur trop petit (caméra trop loin) rend les angles du
bras peu fiables — l'application les signale alors comme « à écarter ».

---

## Limites connues

- Mesures **2D** : une rotation hors du plan de l'image n'est pas mesurable.
- Caméra **non calibrée** : l'échelle suppose l'objectif perpendiculaire au joueur et une
  distance constante (± 10 à 15 %). L'outil sert à suivre un joueur **par rapport à lui-même**,
  pas à produire une mesure absolue.
- Vitesse de balle, vitesse de raquette et rotations ne sont pas mesurables avec une seule
  caméra : le bilan les marque « non évaluable ».

---

## Dépannage

| Symptôme | Piste |
|---|---|
| « Le serveur ne répond pas » | le backend n'est pas lancé, ou pas sur le port 5000 |
| « Aucune vue n'a pu être analysée » | ouvre la séance : le motif est affiché par vue (format, durée, joueur non détecté) |
| Modèle de pose non téléchargé | première analyse sans internet : relance une fois connecté |
| Suppression incomplète sous Windows | une vidéo est encore ouverte dans un lecteur : ferme-la, puis supprime |
| Encodage vidéo impossible | installe `imageio-ffmpeg` (`pip install -r backend/requirements.txt`) |
