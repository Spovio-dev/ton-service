# Phase 2 — Gestion des comptes

## 2.1 API implémentées

- [x] `POST /api/inscription` accepte `athlete` / `coach`, crée `User` + `Membership`
- [x] Normalisation des IDs utilisateur (e-mail comme clé stable)
- [x] `GET/PATCH /api/utilisateurs/<id>` (actif, rôle) — admin
- [x] `POST /api/utilisateurs` (création par admin)
- [x] `GET/PATCH/DELETE /api/organisations/<id>`
- [x] `GET/POST/PATCH/DELETE /api/clubs`, `/api/equipes`
- [x] `GET/PATCH /api/profil/athlete/<id>` (taille, poids, main, niveau, date de naissance)
- [x] `GET /api/profil/moi` → taille pré-rempliable dans le formulaire d'analyse
- [x] `GET/POST/DELETE /api/invitations` — le coach invite par e-mail, lien signé
- [x] `POST /api/invitations/accepter` — crée le compte et le membership
- [x] `POST /api/mot-de-passe/demande` — token 60 min, écrit dans les logs en dev
- [x] `POST /api/mot-de-passe/reinitialise` — vérifie token, change le mot de passe
- [x] `POST /api/email/verification-demande` / `GET /api/email/verifie/<token>`
- [x] Export RGPD `GET /api/mes-donnees` (JSON de tous ses enregistrements)
- [x] Suppression de compte `DELETE /api/mon-compte` (anonymise AuditLog, supprime tokens)

## 2.2 À faire

- [ ] Envoi réel des e-mails (SMTP / SendGrid) — aujourd'hui log en développement
- [ ] Écran React « Invitations » (accepter un lien)
- [x] Écran React « Réinitialiser le mot de passe » (`Connexion`, onglet « Mot de passe oublié »)
- [ ] 2FA optionnelle (TOTP) pour les admins
- [ ] Connexion Google (OAuth2)
- [ ] Formulaire d'édition du profil athlète dans l'interface
- [ ] Étape de vérification d'e-mail bloquante avant première analyse

## 2.3 Critères d'acceptation

- [x] Un coach peut inviter un athlète et obtenir un lien valable 7 jours
- [x] Un athlète peut réinitialiser son mot de passe avec un token à usage unique
- [x] La taille du profil est renvoyée par `/api/profil/moi`
- [x] Aucun token n'est réutilisable
