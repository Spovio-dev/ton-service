# Spovio — Rally Roster Court Hub

Interface « Team Workspace in deep green » (Dashboard v22) branchée sur le backend Flask
`backend/app.py`. Elle remplace l'ancien écran de démonstration par une vraie authentification,
un espace joueur, un espace coach et un espace administration.

- Vert terrain profond + jaune balle, avec les **8 couleurs d'étape exactes** de la vidéo annotée.
- Analyse réelle : envoi vidéo au pipeline, vidéo annotée, vidéo avec arrêts, images d'étape,
  mesures et courbes. Le **bilan PDF est généré à la demande** depuis `resultat.json` au premier
  clic sur « Bilan PDF ». Les 8 boutons d'étape amènent la vidéo sur l'image analysée.
- Les scores `/100` sont **calculés par l'IA** depuis les jugements du pipeline
  (`correct/ok = 100`, `surveiller/attention = 60`, `erreur = 20`, sinon part de tuiles fiables).
  Le coach ne saisit que ses remarques ; aucun score n'est saisi manuellement. Les listes et le
  tableau de bord chargent le détail des séances pour afficher ces mêmes scores.
- Une séance filmée peut réunir **plusieurs caméras du même service** (import joueur ou coach) :
  chaque vue est analysée et apparaît comme une analyse distincte, avec un sélecteur de vues sur la
  page de détail. Titre, taille du joueur, découpage et option de coupe sont partagés par toutes les
  vues ; la vue par défaut s'applique aux vidéos ajoutées ensuite et reste modifiable par vidéo.
- Comparaison : le coach compare deux analyses déjà présentes dans l'historique d'un même joueur.
- Séances importées par un coach : vidéos privées, accessibles au coach, au joueur concerné et à
  l'admin uniquement (jeton `?token=` joint aux URLs de fichiers et de bilan PDF).
- Anciens endpoints publics conservés pour l'ancien front : `/api/ping`, `/api/sessions`,
  `/api/services`, `/api/comparer`, `/files/<sid>/<vid>/<nom>`, bilan PDF.

## Démarrage

Terminal 1 — backend Flask (port 5000) :

```sh
cd backend
python -m pip install -r requirements.txt
python app.py
```

Terminal 2 — interface (port 5174, proxy `/api` et `/files` vers le backend) :

```sh
cd rally-roster-court-hub-main
npm install
npm run dev -- --port 5174
```

Ouvre ensuite <http://localhost:5174>. L'interface parle à Flask via le proxy Vite `/api` et
`/files`.

> Node.js ≥ 22 est recommandé pour TanStack Start (le build a aussi été validé en Node 20).

### Comptes de démonstration

| Rôle | E-mail | Mot de passe |
| --- | --- | --- |
| Admin | `wael.nouira@spovio.net` | `admin2026` |
| Coach | `coach@spovio.net` | `coach2026` |
| Joueur | `mahmoud@spovio.net` | `joueur2026` |

Autres joueurs : `sarra@`, `yassine@`, `lina@`, `karim@spovio.net` avec `joueur2026`.
`ines@spovio.net` est suspendue pour tester la gestion des statuts. Le coach démo suit
`mahmoud@`, `sarra@` et `lina@`.

Les mots de passe seedés peuvent être surchargés **au premier lancement** avec
`SPOVIO_ADMIN_PASSWORD`, `SPOVIO_COACH_PASSWORD` et `SPOVIO_PLAYER_PASSWORD`. Les comptes, tokens, notifications et le
journal sont persistés dans `backend/data/auth.json` (mots de passe hashés, tokens Bearer dans
`localStorage` sous `spovio-token`). Les séances et fichiers générés vivent dans
`backend/data/<sid>/`.

## Fonctions

- **Joueur** : inscription/connexion, tableau de bord (heures, statistiques, dernières vidéos,
  notifications, calendrier), envoi d'une ou plusieurs vidéos de la même séance, suivi du
  traitement, détail des 8 étapes avec scores IA et remarques du coach, fichiers téléchargeables,
  profil et mot de passe. Le tableau de bord joueur n'affiche ni « Mon club » ni l'effectif complet ;
  l'accès direct `/effectif` le redirige.
- **Coach** : attribué uniquement par l'admin dans Administration → Comptes. Menu dédié
  (tableau de bord, mes joueurs, vidéos analysées, bibliothèque vidéo, rapports, séances filmées,
  comparer, notifications, profil) sur desktop et dans la barre mobile. Il voit uniquement ses
  joueurs, ses vidéos, ses séances et les analyses reçues de son effectif. Il peut ajouter un joueur
  (rattachement automatique), modifier sa fiche, importer plusieurs caméras dans une même séance
  privée, ajouter ses remarques par étape, choisir le statut de travail
  (`brouillon`, `terminée`, `validée`, `à revoir`) et comparer deux analyses de l'historique d'un
  même joueur. Il ne peut ni s'auto-attribuer le rôle, ni accéder à l'administration, ni supprimer
  d'enregistrement.
- **Membre** : l'effectif complet est réservé à l'admin et au coach.
- **Admin** : vue d'ensemble, gestion des comptes (création, rôle, statut, réinitialisation,
  suppression), gestion des fichiers, historique des joueurs, journal d'activité, publication des
  remarques et des statuts des 8 étapes. Il peut ouvrir l'espace coach pour vérifier.
- **Pipeline** : `resultat.json` reste la source de vérité pour angles, statuts, commentaires,
  scores IA, vidéos, courbes et mesures. `resultat_manuel` ne contient que les remarques du
  coach/admin (les scores reçus sont ignorés). La fiabilité affichée est calculée depuis les
  `tuiles[].fiable` du pipeline (sur 100, `null` si aucune mesure).

### Endpoints coach

- `GET /api/team/roster`, `GET /api/coach/overview`, `GET /api/coach/inbox`
- `GET/POST /api/coach/players`, `GET/PATCH /api/coach/players/<pid>`
- `POST /api/coach/sessions` (import privé, champ `videos` répété pour plusieurs caméras),
  `PUT /api/coach/sessions/<sid>/resultat`, `POST /api/coach/comparer` (deux analyses du même joueur)
- `POST /api/me/sessions` (joueur ou coach) accepte aussi `videos`/`labels`/`crops` répétés ; la
  réponse `{ id, videos }` permet d'ouvrir la première vue et d'associer les aperçus aux autres.

Les endpoints publics historiques (`/api/sessions`, `/api/sessions/<sid>`) n'exposent pas les
séances privées.

## Vérifications

```sh
cd backend && python -m py_compile app.py
cd rally-roster-court-hub-main
npm run lint
npm run build
npm test
```

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/da076793-6f04-46b9-8186-23fe8c682eff).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
