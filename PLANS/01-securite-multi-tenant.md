# Phase 1 — Sécurité et isolation (bloquant)

## 1.1 Routes protégées

- [x] `@login_required` (via `scope_organisation`) sur `/api/sessions…` (GET/POST/DELETE, SSE, PDF)
- [x] Contrôle de propriété sur chaque séance (`session_visible`) — 404 si hors périphérie, pas 403 (fuite d'existence)
- [x] `@login_required` sur `/files/<sid>/<vid>/<nom>`
- [x] URLs de fichiers **signées et temporaires** : `/api/fichiers/<token>` (itsdangerous, 15 min par défaut)
- [x] Anciennes URLs `/files/...` conservées mais protégées (compatibilité)
- [x] Dashboards admin/coach filtrés par organisation
- [x] `app.secret_key` lu depuis `SPOVIO_SECRET_KEY`
- [x] Comptes démo désactivés quand `SPOVIO_ENV=production`
- [ ] CSRF : jeton synchronizer token sur les formulaires (à faire avec React Router + cookie `SameSite=Strict`)
- [x] Rate-limit `/api/connexion` (10 tentatives / 5 min par IP)
- [x] Verrouillage après 5 échecs (15 min, par e-mail)
- [ ] WAF / reverse proxy (déploiement)

## 1.2 Multi-tenant

- [x] Chaque table métier porte `organisation_id` (Analysis, AthleteProfile, Team, Club, Subscription, UsageEvent…)
- [x] Décorateur central `scope_organisation()` → `g.org_ids`, `g.role`
- [x] Règle RBAC :
  - `athlete` → ses propres analyses (`athlete_id` / `proprietaire_id`)
  - `coach` → analyses de ses athlètes (`AthleteProfile.entraineur_id`)
  - `club_admin` → toutes les analyses de son organisation
  - `super_admin` → tout
- [x] Séances rattachées à `Analysis` en base (ligne créée à `POST /api/sessions`)
- [x] Migration des séances existantes sans propriétaire → `admin@spovio.local` / `org-default`
- [x] helpers `user_par_email()`, `organisations_de()` (IDs normalisés sur l'e-mail)
- [ ] Migration Alembic (remplacer `db.create_all()`)

## 1.3 Critères d'acceptation

- [x] Un athlète connecté ne peut pas lire/supprimer la séance d'un autre (404)
- [x] Un coach connecté voit les séances de ses athlètes uniquement
- [x] Un anonyme reçoit 401 sur toute route `/api/sessions…` et `/files/...`
- [x] Un lien `/api/fichiers/<token>` expire et devient 403
- [x] Après 5 mots de passe erronés, 429 avec message clair
