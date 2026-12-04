# Phase 5 — Exceptions et cas d'erreur du pipeline

## 5.1 Format d'erreur unique

- [x] `{ok:false, code, message, erreur}` sur toute erreur API
- [x] Gestionnaires globaux : 400, 401, 403, 404, 405, 409, 413, 422, 429, 500
- [x] `RequestEntityTooLarge` → 413 avec `code: FICHIER_TROP_GROS`
- [x] Exception inattendue → 500 avec `code: ERREUR_INTERNE`, trace dans les logs uniquement
- [~] Code d'erreur affiché dans l'interface (`messageErreur()` ajoute le code) — action de reprise contextuelle à généraliser

## 5.2 Cas métier à gérer

| Cas | Comportement attendu | Statut |
|---|---|---|
| Aucun joueur détecté | « joueur introuvable » + conseils de cadrage | [~] diagnostic C déjà calculé, message à-inline |
| Plusieurs personnes | choix par clic ou plus grand joueur | [ ] |
| Joueur partiellement hors cadre | fiabilité C + avertissement | [x] diagnostic |
| Aucun service détecté | proposer découpage manuel | [~] `/api/services` renvoie `services: []` |
| Vidéo corrompue / codec | conversion FFmpeg auto, sinon erreur claire | [ ] |
| Vidéo verticale | détection rotation (métadonnées) | [ ] |
| FPS < 25 ou variable | avertir précision réduite | [ ] |
| Gaucher / droitier | paramètre profil, détection dépendante | [x] champ `position`, à brancher |
| Coup autre que service | message explicite hors périmètre | [ ] |
| Upload interrompu | chunked / tus avec reprise | [ ] |
| Quota dépassé / abonnement expiré | 402 / 429 clair | [x] |
| Disque plein / worker en panne | alerte admin + statut échec | [ ] |

## 5.3 Critères d'acceptation

- [x] Aucune erreur 500 n'expose de trace Python au client
- [~] Chaque cas du tableau possède son test (couverture SaaS/quota/401/404 ajoutée dans `test_saas.py`, cas vidéo à compléter)
- [ ] Chaque message d'erreur propose une action concrète
