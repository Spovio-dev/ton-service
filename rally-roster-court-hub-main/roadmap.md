# Spovio — feuille de route

## Réalisé

- [x] Backend Flask : authentification réelle (login, inscription, `me`, logout, profil, mot de passe)
- [x] Comptes seedés : admin `wael.nouira@spovio.net`, joueurs de démonstration, compte suspendu
- [x] Admin : vue d'ensemble, comptes, fichiers, historique joueurs, journal d'activité
- [x] Persistance JSON (`backend/data/auth.json`), mots de passe hashés, tokens Bearer
- [x] Ownership des séances (`user_id`), migration des anciennes séances vers l'admin
- [x] Notifications et journal générés aux étapes clés (connexion, envoi, fin/erreur, actions admin)
- [x] Design vert tennis style Dashboard v22 (membres, heures, stats, vidéos, notifications, calendrier)
- [x] 8 couleurs d'étape synchronisées avec la vidéo annotée (`--e1`…`--e8`)
- [x] Connexion / création de compte joueur branchées sur l'API Flask
- [x] Tableau de bord joueur (stats, dernières vidéos, notifications, calendrier)
- [x] Analyses : envoi vidéo au pipeline, liste, détail 8 étapes, vidéo annotée, vidéo avec arrêts,
      images d'étape, mesures, courbes et PDF ; boutons d'étape avec saut à la frame analysée
- [x] Scores `/100` calculés par l'IA depuis les jugements du pipeline ; coach/admin ne saisissent
      que des remarques et des statuts (les scores reçus par l'API sont ignorés)
- [x] Espace admin : comptes, fichiers, historique joueurs, journal, publication des remarques
- [x] Compatibilité conservée avec l'ancien front (`/api/sessions`, `/api/services`, `/files/...`)
- [x] Rôle Coach attribué par l'admin uniquement (aucune self-assignation, pas de suppression)
- [x] Effectif séparé des comptes (`AUTH["roster"]`) avec coach référent, notes et séances à venir
- [x] Espace coach : tableau de bord, mes joueurs, vidéos, bibliothèque, rapports, séances filmées,
      comparer, notifications (menu desktop + grille mobile lisible sans défilement horizontal)
- [x] Analyse coach : statuts de travail, fiabilité, remarques par étape ; comparaison de deux
      analyses de l'historique d'un même joueur (`POST /api/coach/comparer`)
- [x] Import de plusieurs caméras dans une même séance filmée (`videos` répété) ; vues accessibles
      depuis le sélecteur « Vues de la séance » sur la page d'analyse — côté coach (séance privée)
      **et côté joueur** (`/api/me/sessions`, titre/taille/coupe partagés, vue par défaut modifiable
      par vidéo)
- [x] Fichiers et bilan PDF privés protégés par token ; séances privées absentes des endpoints publics
- [x] Bilan PDF généré à la demande depuis `resultat.json` et servi par `/files/.../bilan.pdf?token=`
- [x] Scores IA visibles dans les listes/dashboards joueur et coach (détail chargé côté frontal)
- [x] Espace joueur épuré : plus de « Mon club », ni d'effectif complet ; tous les résultats IA et
      les remarques du coach restent visibles
- [x] Messages « Backend Spovio connecté / analyses et mesures réelles » supprimés de l'UI
- [x] Vérifications : `py_compile`, `npm run lint`, `npm run build`, `npm test`, smoke tests HTTP

## À venir

- [ ] Réinitialisation de mot de passe par e-mail (actuellement via l'admin)
- [ ] Rafraîchissement automatique des tokens et expiration configurable
- [ ] Remplacement du stockage JSON par une base de données pour un usage multi-serveur
