# Phase 6 — Fonctionnalités produit par rôle

## Athlète

- [ ] Historique avec courbe de progression (angle d'armé, durée d'accélération…)
- [ ] Objectifs et alertes (« ton genou fléchit moins qu'il y a 2 mois »)
- [ ] Comparaison avec soi-même (avant/après), un autre joueur, le Top 100
- [x] Partage d'un bilan par lien temporaire signé (15 min, révocable)

## Coach

- [ ] Liste d'athlètes avec filtres, notes privées par séance
- [ ] Annotation sur les images, commentaires vidéo
- [ ] Plans d'exercices assignés après analyse
- [ ] Analyse en lot pour un groupe (stage, académie)
- [x] Bilan PDF white-label (logo + couleur du club) — backend
- [ ] Validation du bilan par le coach avant envoi (`AnalysisShare.permissions.review` existe)

## Super admin

- [ ] Statistiques d'usage, revenus, coût de calcul par analyse, santé des jobs
- [x] Journal d'audit consultable via `GET /api/audit`
- [x] Feature flags modifiables `GET/PUT /api/features/admin` (aujourd'hui en dur)
- [ ] Impersonation contrôlée pour le support + trace d'audit

## Transverse

- [x] Notifications en base `GET /api/notifications` (analyse terminée, invitation, quota)
- [ ] Envoi e-mail réel des notifications
- [ ] Multilingue FR / AR / EN + RTL
- [ ] PWA / application mobile + guide de placement caméra
- [ ] Autres coups (forehand, revers) — feuille de route

## Critères d'acceptation

- [x] Le partage de bilan ne révèle pas les autres données de la séance
- [ ] Le PDF club contient le logo et la couleur configurés
