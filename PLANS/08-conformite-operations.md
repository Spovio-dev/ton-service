# Phase 8 — Conformité et opérations

## Juridique

- [ ] Consentement explicite pour filmer et stocker (mineurs : autorisation parentale)
- [ ] Politique de rétention + suppression automatique (durée par plan)
- [ ] Conditions d'utilisation, politique de confidentialité, mentions légales
- [x] Export des données personnelles (`GET /api/mes-donnees`)
- [x] Suppression de compte (`DELETE /api/mon-compte`)
- [ ] Conformité RGPD + loi tunisienne sur les données personnelles (validation juridique)

## Opérations

- [ ] Journalisation structurée (JSON logs)
- [ ] Monitoring Sentry + Prometheus/Grafana
- [ ] Sauvegardes automatiques de la base + restauration testée
- [ ] Alertes (disque plein, worker en panne, quota, erreurs 500)
- [ ] CI/CD GitHub Actions : ruff, pytest, oxlint, build
- [ ] Environnements dev / staging / production
- [ ] Tests de charge (3+ analyses simultanées)
- [ ] Documentation API OpenAPI (Swagger)
- [ ] API publique pour intégrer les clubs (plus tard)

## Sécurité production

- [x] `SPOVIO_SECRET_KEY` obligatoire en production (refus de démarrer sinon)
- [x] Comptes démo désactivés en production
- [ ] Rotation des tokens,.headers de sécurité (HSTS, CSP, X-Frame-Options)
