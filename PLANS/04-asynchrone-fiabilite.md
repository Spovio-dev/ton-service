# Phase 4 — Traitement asynchrone et fiabilité

## 4.1 État actuel

Le pipeline tourne dans un thread du process Flask, sérialisé par `TRAVAIL = Semaphore(1)`.
Cela fonctionne pour 1 utilisateur mais bloque dès 3 analyses simultanées.

## 4.2 À faire

- [ ] File de tâques **RQ** (plus simple) ou **Celery + Redis**
- [ ] L'API crée un job et répond `202 ACCEPTED` avec `job_id`
- [ ] États : `en_attente → en_cours → terminée / échouée / annulée`
- [ ] Workers séparés, GPU ou machine dédiée
- [ ] Reprise après crash, retry automatique (3 fois), timeout par job
- [ ] Nettoyage des jobs bloqués (`interrompu` → `échoué`)
- [ ] `POST /api/sessions/<sid>/annuler`
- [ ] Priorité selon le plan (Pro avant Gratuit)
- [ ] Migration SQLite → **PostgreSQL**
- [ ] Alembic pour les migrations de schéma
- [ ] Stockage vidéo **S3 / Cloudflare R2 / MinIO** + durée de rétention par plan
- [ ] Healthcheck des workers dans le dashboard admin

## 4.3 Critères d'acceptation

- [ ] 3 utilisateurs peuvent lancer une analyse en même temps sans blocage
- [ ] Redémarrer un worker ne perd pas les jobs en attente
- [ ] Une analyse annulée libère le quota et le worker
