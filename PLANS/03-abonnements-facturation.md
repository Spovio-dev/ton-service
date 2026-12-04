# Phase 3 — Abonnements, quotas et facturation

## 3.1 Modèles et plans

- [x] Table `Subscription` (plan, statut, début, fin, essai, org_id)
- [x] Table `UsageEvent` (1 ligne par analyse consommée)
- [x] Plans `gratuit` (3 analyses/mois), `pro` (coach), `club`, plus `starter`/`elite` (compatibilité)
- [x] Quotas : analyses/mois, athlètes, Go de stockage, minutes de vidéo
- [x] Subscription par défaut créée pour `org-default`
- [x] `GET /api/abonnement` → plan, quota, usage, jours restants

## 3.2 Contrôle

- [x] `POST /api/sessions` vérifie le quota **avant** l'upload → `402 PAYMENT_REQUIRED` ou `429 QUOTA_EXCEEDED`
- [x] `UsageEvent` créé au lancement, `Analysis.etat` mis à jour à la fin
- [x] Message clair « Quota atteint, passe au plan Pro » (pas de 500)
- [ ] Crédits à l'unité (pay-per-use) — **revenu le plus rentable**, à prioriser

## 3.3 Paiement

- [ ] Stripe (France) : checkout, webhooks, échecs, relances, annulation
- [ ] Konnect / Flouci / virement manuel validé par un admin (Tunisie)
- [ ] Factures PDF
- [~] Écran React « Facturation » : plan, jauge de quota (`BandeauAbonnement`, jauge dans la barre) — **factures et changement de plan restent à faire**
- [ ] Feature flags par plan (certains modules réservés aux plans supérieurs)

## 3.4 Critères d'acceptation

- [x] Le 4e analyste du plan gratuit reçoit 429 avec `code: QUOTA_EXCEEDED`
- [x] Un plan expiré reçoit 402 avec `code: ABONNEMENT_EXPIRE`
- [x] Le compteur se remet à zéro au début du mois
