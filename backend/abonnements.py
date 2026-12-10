"""Plans, quotas et consommation : la logique SaaS centrale.

Un quota est vérifié AVANT le lancement d'une analyse, pour répondre 402/429
avec un message clair plutôt qu'une erreur 500 après 3 minutes de calcul.
"""

from datetime import datetime, timedelta

from flask import g

from base_donnees import db, Organization, Subscription, UsageEvent, AthleteProfile

PLANS = {
    "gratuit": dict(analyses=3, athletes=3, stockage_go=1, minutes_video=10, priorite=0),
    "starter": dict(analyses=10, athletes=10, stockage_go=10, minutes_video=60, priorite=1),
    "pro": dict(analyses=100, athletes=50, stockage_go=100, minutes_video=600, priorite=2),
    "club": dict(analyses=1000, athletes=500, stockage_go=1000, minutes_video=6000, priorite=3),
    "elite": dict(analyses=10000, athletes=5000, stockage_go=5000, minutes_video=60000, priorite=4),
}
PLAN_PAR_ROLE = {"super_admin": "elite", "club_admin": "club", "coach": "pro", "athlete": "gratuit"}


def abonnement_de(org_id):
    """Renvoie (et crée si besoin) l'abonnement de l'organisation."""
    sub = Subscription.query.filter_by(organisation_id=org_id).first()
    if sub is None:
        if not Organization.query.get(org_id):
            db.session.add(Organization(id=org_id, nom=org_id))
            db.session.commit()
        fin = datetime.utcnow() + timedelta(days=14)
        sub = Subscription(organisation_id=org_id, plan="gratuit", statut="essai", fin=fin)
        db.session.add(sub)
        db.session.commit()
    return sub


def quota_de(sub):
    return PLANS.get(sub.plan, PLANS["gratuit"]).copy()


def usage_du_mois(org_id):
    debut = datetime.utcnow().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return UsageEvent.query.filter(
        UsageEvent.organisation_id == org_id,
        UsageEvent.créé_le >= debut,
    ).count()


def verifier_quota(org_id, minutes=0.0):
    """Renvoie ``(code, message, statut)`` si le quota empêche l'analyse, sinon ``None``."""
    sub = abonnement_de(org_id)
    quota = quota_de(sub)
    if sub.statut in ("expirée", "annulée") or (sub.fin and sub.fin < datetime.utcnow()):
        return ("ABONNEMENT_EXPIRE",
                "Ton abonnement est expiré. Renouvelle-le pour lancer une nouvelle analyse.", 402)
    utilise = usage_du_mois(org_id)
    if utilise >= quota["analyses"]:
        return ("QUOTA_EXCEEDED",
                f"Quota atteint : {utilise}/{quota['analyses']} analyses ce mois. "
                f"Passe à un plan supérieur ou achète des crédits.", 429)
    if minutes and sub.plan == "gratuit" and minutes > quota["minutes_video"]:
        return ("QUOTA_VIDEO",
                f"Le plan gratuit limite les vidéos à {quota['minutes_video']} minutes par mois.", 429)
    return None


def consommer(org_id, analyse_id, utilisateur_id=None, minutes=0.0):
    """Enregistre l'analyse consommée."""
    db.session.add(UsageEvent(
        organisation_id=org_id,
        utilisateur_id=utilisateur_id,
        analyse_id=analyse_id,
        type="analyse",
        minutes_video=float(minutes or 0),
    ))
    db.session.commit()


def resume(org_id):
    """Vue synthétique renvoyée par ``GET /api/abonnement``."""
    sub = abonnement_de(org_id)
    quota = quota_de(sub)
    utilise = usage_du_mois(org_id)
    athletes = AthleteProfile.query.filter_by(organisation_id=org_id).count()
    return dict(
        organisation_id=org_id,
        plan=sub.plan,
        statut=sub.statut,
        début=sub.début.isoformat(timespec="seconds") if sub.début else None,
        fin=sub.fin.isoformat(timespec="seconds") if sub.fin else None,
        quota=quota,
        usage=dict(analyses=utilise, athlètes=athletes),
        restant=max(0, quota["analyses"] - utilise),
        jours_restants=(sub.fin.date() - datetime.utcnow().date()).days if sub.fin else None,
    )


def organisation_courante():
    """Organisation de portée : première organisation accessible ou org-default."""
    orgs = getattr(g, "org_ids", None)
    if isinstance(orgs, set) and orgs:
        return sorted(orgs)[0]
    return "org-default"
