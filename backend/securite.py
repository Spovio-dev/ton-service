"""Sécurité centrale de SPOVIO : RBAC, multi-tenant, erreurs uniformes, tokens signés.

Toute route métier doit passer par ``scope_organisation``. Le décorateur remplit :
  - ``g.user_id`` : identifiant (e-mail) de l'utilisateur connecté ;
  - ``g.role`` : rôle effectif ;
  - ``g.org_ids`` : organisations accessibles (``None`` = toutes, pour le super admin).

Le contrôle de propriété d'une séance se fait ensuite avec ``session_visible(meta)``.
"""

import threading
import time
from collections import defaultdict
from functools import wraps

from flask import current_app, g, jsonify, request
from flask_login import current_user
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired

from base_donnees import db, Membership, AthleteProfile, AuditLog

# ---------------------------------------------------------------- format d'erreur unique
CODES = {
    400: ("VALIDATION", "Requête invalide"),
    401: ("AUTH_REQUIRED", "Connecte-toi pour continuer."),
    403: ("FORBIDDEN", "Droit insuffisant pour cette action."),
    404: ("INTROUVABLE", "Ressource introuvable."),
    405: ("METHODE_INTERDITE", "Méthode non autorisée."),
    409: ("CONFLIT", "L'état de la ressource empêche cette action."),
    413: ("FICHIER_TROP_GROS", "Le fichier envoyé est trop volumineux."),
    422: ("TRAITEMENT_IMPOSSIBLE", "Le contenu envoyé ne peut pas être traité."),
    429: ("TROP_DE_requetes", "Trop de requêtes, réessaie dans quelques instants."),
    500: ("ERREUR_INTERNE", "Une erreur interne est survenue. L'équipe a été prévenue."),
}


def erreur(code, message, statut, **extra):
    """Réponse d'erreur uniforme : {ok:false, code, message, erreur, ...}."""
    charge = dict(ok=False, code=code, message=message, erreur=message)
    charge.update(extra)
    return jsonify(charge), statut


def erreur_standard(statut, message=None):
    code, defaut = CODES.get(statut, ("ERREUR", "Erreur inattendue"))
    return erreur(code, message or defaut, statut)


# ---------------------------------------------------------------- RBAC / multi-tenant
def organisations_de(user_id, role):
    """Organisations accessibles. ``None`` signifie « toutes » (super_admin)."""
    if role == "super_admin":
        return None
    if not user_id:
        return set()
    return {m.organisation_id for m in Membership.query.filter_by(user_id=user_id, actif=True).all()}


def dans_organisation(org_id):
    """Vérifie qu'une organisation est dans le périmètre courant."""
    if getattr(g, "role", None) == "super_admin":
        return True
    if not org_id:
        return True  # ressource sans organisation : le propriétaire décide
    return org_id in (getattr(g, "org_ids", None) or set())


def scope_organisation(f):
    """Exige une session ouverte et calcule le périmètre de l'utilisateur."""

    @wraps(f)
    def wrapper(*args, **kwargs):
        if not current_user or not current_user.is_authenticated:
            return erreur_standard(401)
        role = getattr(current_user, "role", "athlete") or "athlete"
        g.user_id = current_user.id
        g.role = role
        g.org_ids = organisations_de(current_user.id, role)
        return f(*args, **kwargs)

    return wrapper


def exige_roles(*roles):
    """Exige l'un des rôles indiqués (le super admin passe toujours)."""

    def decorateur(f):
        @wraps(f)
        def wrapper(*args, **kwargs):
            if not current_user or not current_user.is_authenticated:
                return erreur_standard(401)
            role = getattr(current_user, "role", "athlete")
            if role != "super_admin" and role not in roles:
                return erreur_standard(403)
            return f(*args, **kwargs)

        return wrapper

    return decorateur


def session_visible(meta):
    """Une séance est-elle visible par l'utilisateur courant ?

    Les séances historiques sans propriétaire sont considérées comme appartenant
    à l'administration (migration faite au chargement dans ``app.py``).
    """
    role = getattr(g, "role", None)
    if role is None:
        return False
    if role == "super_admin":
        return True
    org = meta.get("organisation_id")
    if not dans_organisation(org):
        return False
    proprietaire = meta.get("proprietaire_id")
    athlete = meta.get("athlete_id")
    if role == "athlete":
        return proprietaire == g.user_id or athlete == g.user_id
    if role == "club_admin":
        # Le responsable de club voit toutes les analyses de son organisation.
        return True
    if role == "coach":
        if proprietaire == g.user_id or athlete == g.user_id:
            return True
        # Un coach ne voit QUE ses athlètes, pas tous ceux de l'organisation.
        if athlete:
            profil = AthleteProfile.query.get(athlete)
            return bool(profil and profil.entraineur_id == g.user_id)
        return False
    return False


# ---------------------------------------------------------------- URLs signées
def serie(salt):
    return URLSafeTimedSerializer(current_app.secret_key, salt=salt)


def signer_fichier(sid, vid, nom, duree=900):
    """Jeton à usage général pour télécharger un fichier de séance (15 min)."""
    return serie("spovio-fichier").dumps(dict(s=sid, v=vid, n=nom))


def verifier_fichier(token):
    try:
        donnees = serie("spovio-fichier").loads(token, max_age=900)
    except (BadSignature, SignatureExpired):
        return None
    if not all(isinstance(donnees.get(k), str) for k in ("s", "v", "n")):
        return None
    if not donnees["v"].startswith("v") or not donnees["v"][1:].isdigit():
        return None
    if "/" in donnees["n"] or "\\" in donnees["n"] or ".." in donnees["n"]:
        return None
    return donnees


def signer_partage(sid, vid, duree=3600):
    """Jeton de partage public d'un bilan (1 h par défaut)."""
    return serie("spovio-partage").dumps(dict(s=sid, v=vid))


def verifier_partage(token):
    try:
        return serie("spovio-partage").loads(token, max_age=3600)
    except (BadSignature, SignatureExpired):
        return None


def signer_token(donnees, salt, duree=3600):
    """Jeton générique (invitation, reset mot de passe, vérification e-mail)."""
    return serie(salt).dumps(donnees)


def verifier_token(token, salt, duree=3600):
    try:
        return serie(salt).loads(token, max_age=duree)
    except (BadSignature, SignatureExpired):
        return None


# ---------------------------------------------------------------- anti brute-force
_VERROU = threading.Lock()
_TENTATIVES = defaultdict(list)     # ip -> [horodatages]
_ECHECS = {}                        # email -> [nombre, fin de verrouillage]
LIMITE_IP = 10
FENETRE_IP = 300
LIMITE_ECHECS = 5
DUREE_VERROU = 900


def _ip():
    return request.remote_addr or "?"


def verifier_connexion(email):
    """Renvoie un triplet (code, message, statut) si la connexion doit être refusée."""
    maintenant = time.time()
    with _VERROU:
        ip = _ip()
        recentes = [t for t in _TENTATIVES[ip] if maintenant - t < FENETRE_IP]
        _TENTATIVES[ip] = recentes
        if len(recentes) >= LIMITE_IP:
            return "TROP_DE_requetes", "Trop de tentatives depuis cette adresse. Réessaie dans 5 minutes.", 429
        etat = _ECHECS.get(email)
        if etat and etat[1] > maintenant:
            return "COMPTE_VERROUILLE", "Compte verrouillé après 5 échecs. Réessaie dans 15 minutes.", 429
        if etat and etat[1] <= maintenant:
            _ECHECS.pop(email, None)
    return None


def enregistrer_tentative():
    with _VERROU:
        _TENTATIVES[_ip()].append(time.time())


def enregistrer_echec(email):
    avec_verrou = verifier_connexion(email) is not None
    if avec_verrou:
        return
    with _VERROU:
        nombre, _ = _ECHECS.get(email, (0, 0))
        nombre += 1
        _ECHECS[email] = [nombre, time.time() + DUREE_VERROU if nombre >= LIMITE_ECHECS else 0]


def reinitialiser_echec(email):
    with _VERROU:
        _ECHECS.pop(email, None)


# ---------------------------------------------------------------- journal d'audit
def audit(action, ressource_type, ressource_id=None, resultat="ok", details=None, organisation_id=None):
    """Trace une action sensible. N'interrompt jamais la requête si l'audit échoue."""
    try:
        utilisateur = getattr(g, "user_id", None)
        if not utilisateur and current_user and current_user.is_authenticated:
            utilisateur = current_user.id
        if organisation_id is None:
            orgs = getattr(g, "org_ids", None)
            organisation_id = next(iter(orgs)) if isinstance(orgs, set) and orgs else None
        db.session.add(AuditLog(
            utilisateur_id=utilisateur,
            organisation_id=organisation_id,
            action=action,
            ressource_type=ressource_type,
            ressource_id=ressource_id,
            résultat=resultat,
            détails=details,
        ))
        db.session.commit()
    except Exception:
        db.session.rollback()
