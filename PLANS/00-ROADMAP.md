# SPOVIO SaaS — Roadmap maîtresse

> Objectif : transformer l'outil d'analyse en SaaS vendable. Ce fichier est la source de vérité :
> aucune étape du document « Manques fonctionnels et logique métier » ne doit être perdue.
> Chaque phase possède son propre fichier dans `PLANS/` avec des cases à cocher.

## Ordre d'exécution (recommandé par le document)

| # | Phase | Fichier | Statut | Bloque |
|---|---|---|---|---|
| 1 | Sécurité + multi-tenant | `01-securite-multi-tenant.md` | **EN COURS → socle implémenté** | Mise en ligne |
| 2 | Validation sur vidéos réelles | `07-qualite-analyse.md` | À faire (clubs pilotes requis) | Crédibilité produit |
| 3 | Exceptions pipeline + file + PostgreSQL | `05-exceptions-pipeline.md`, `04-asynchrone-fiabilite.md` | Exceptions implémentées, file à faire | Montée en charge |
| 4 | CRUD comptes, invitations, reset mot de passe | `02-comptes-invitations.md` | **Implémenté (API)** | Autonomie utilisateur |
| 5 | Quotas puis facturation | `03-abonnements-facturation.md` | Quotas implémentés, paiement à faire | Revenu |
| 6 | Progression, notifications, PDF white-label | `06-produit-par-role.md` |Notifications/white-label implémentés, progression à faire | Rétention |
| 7 | UI/UX | `09-ui-ux.md` | Guide de filmage + états implémentés, reste à faire | Adoption |
| 8 | Conformité + ops | `08-conformite-operations.md` | À faire | Légal / production |

## Règles de travail

1. **Ne jamais casser les tests existants** (48 historiques + 29 SaaS = 77 au 17/11/2026) : toute nouvelle route s'accompagne de son test.
2. **Format d'erreur unique** : `{"ok": false, "code": "...", "message": "...", "erreur": "..."}`
   (la clé `erreur` est conservée pour compatibilité avec l'interface actuelle).
3. **Toute requête métier passe par `scope_organisation()`** : aucune route ne filtre « à la main ».
4. **Toute séance a un propriétaire** (`proprietaire_id`, `organisation_id`, `athlete_id`) et une ligne `Analysis`.
5. **Aucun secret en dur** : `SPOVIO_SECRET_KEY`, comptes démo désactivés si `SPOVIO_ENV=production`.
6. **Toute action sensible est tracée** dans `AuditLog`.

## Légende des statuts

- `[x]` implémenté et testé
- `[~]` partiellement implémenté
- `[ ]` à faire
- `[!]` bloqué par une dépendance externe (clubs vidéos, credentials Stripe, etc.)
