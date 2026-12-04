"""Authentification simple pour SPOVIO - ajoute login/logout sans casser l'existant.
Utilise bcrypt pour le hashage des mots de passe.
Stocke les utilisateurs en mémoire + optionnel petit fichier JSON.
Ne touche pas au stockage `data/` existant ni aux API Flask.
Gestion de la disponibilité des fonctionnalités et RBAC.
SQLAlchemy models organisés par phases (non importés au niveau module).
"""

import os
import re
import json
import bcrypt
import uuid as uuid_mod
from datetime import datetime
from werkzeug.security import generate_password_hash, check_password_hash
from flask import request, jsonify
from flask_login import UserMixin, login_user, logout_user, current_user
from flask_sqlalchemy import SQLAlchemy

# Initialisation SQLAlchemy sans lier immédiatement à l'app Flask.
db = SQLAlchemy()

# Utilisateurs en mémoire (pour l'instant - à remplacer par une BDD plus tard)
# Format: {email: {"password_hash": "...", "role": "...", "club_id": "..."}}
USERS_DB = {}

# Sauvegarde légère : les comptes créés depuis l'interface survivent au redémarrage.
FICHIER_USERS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "utilisateurs.json")


def _charger_utilisateurs():
    try:
        with open(FICHIER_USERS, encoding="utf-8") as fh:
            donnees = json.load(fh)
        if isinstance(donnees, dict):
            USERS_DB.update(donnees)
    except (OSError, ValueError):
        pass


def _sauver_utilisateurs():
    try:
        os.makedirs(os.path.dirname(FICHIER_USERS), exist_ok=True)
        tmp = FICHIER_USERS + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(USERS_DB, fh, ensure_ascii=False, indent=1)
        os.replace(tmp, FICHIER_USERS)
    except OSError:
        pass


_charger_utilisateurs()

# --- Configuration de disponibilité des fonctionnalités ---
# Statuts: AVAILABLE, IN_DEVELOPMENT, COMING_SOON, DISABLED

FEATURE_AVAILABILITY = {
    # TENNIS
    "tennis_serve_analysis": {"statut": "AVAILABLE", "catégorie": "tennis",
                             "description": "Module existant : analyse du service de tennis"},
    "tennis_forehand": {"statut": "IN_DEVELOPMENT", "catégorie": "tennis",
                        "description": "Analyse de la frappe de forehand"},
    "tennis_backhand": {"statut": "IN_DEVELOPMENT", "catégorie": "tennis",
                        "description": "Analyse de la frappe de revers"},
    "tennis_volley": {"statut": "COMING_SOON", "catégorie": "tennis",
                     "description": "Analyse du volley"},
    "tennis_smasch": {"statut": "COMING_SOON", "catégorie": "tennis",
                      "description": "Analyse du smash"},
    # JUMP
    "jump_module": {"statut": "COMING_SOON", "catégorie": "jump",
                    "description": "Module d'analyse de saut (CMJ, SJ, etc.)"},
    # SPRINT
    "sprint_module": {"statut": "COMING_SOON", "catégorie": "sprint",
                      "description": "Module d'analyse de sprint (5m, 10m, 20m, etc.)"},
    # LIFT
    "lift_module": {"statut": "COMING_SOON", "catégorie": "lift",
                    "description": "Module d'analyse de musculation (squat, bench, etc.)"},
}

# --- Modèles d'appartenance et d'utilisateur (définis dans cet ordre pour résolveur SQLAlchemy) ---

class Membership(db.Model):
    """Appartenance d'un utilisateur à une organisation avec un rôle."""
    __tablename__ = "membership"

    id = db.Column(db.String(50), primary_key=True, default=lambda: str(uuid_mod.uuid4())[:8])
    user_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=False)
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=False)
    role = db.Column(db.String(20), nullable=False)  # "super_admin", "club_admin", "coach", "athlete"
    actif = db.Column(db.Boolean, default=True)
    assigned_at = db.Column(db.DateTime, default=datetime.utcnow)
    revoked_at = db.Column(db.DateTime, nullable=True)

    # Clé unique user+org
    __unique_constraint__ = ("user_id", "organisation_id")


class User(UserMixin, db.Model):
    """Utilisateur du système - peut être Super Admin, Club Admin, Coach ou Athlete."""
    __tablename__ = "user"

    id = db.Column(db.String(120), primary_key=True, default=lambda: str(uuid_mod.uuid4())[:8])
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(128), nullable=False)
    actif = db.Column(db.Boolean, default=True)
    email_verifie = db.Column(db.Boolean, default=False)
    dernier_connexion = db.Column(db.DateTime, nullable=True)

    # Liens selon le rôle - all Memberships pour cet utilisateur
    organisations = db.relationship(
        "Membership", backref="user", lazy="dynamic")

    def defined_role(self):
        # Retourne le rôle principal de l'utilisateur (pour compatibilité)
        membership = self.organisations.filter(Membership.actif == True).first()
        if membership:
            return membership.role
        return "athlete"

    def verify_password(self, password):
        return check_password_hash(self.password_hash, password)

    def set_password(self, password):
        self.password_hash = generate_password_hash(password)

    def __repr__(self):
        return f"<User {self.email} role={self.defined_role()}>"


class Organization(db.Model):
    """Organisation / club dans la plateforme SPOVIO."""
    __tablename__ = "organization"

    id = db.Column(db.String(50), primary_key=True)
    nom = db.Column(db.String(120), nullable=False)
    description = db.Column(db.Text, nullable=True)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)

    membres = db.relationship(
        "Membership", backref="organisation", lazy="dynamic")


class Club(db.Model):
    """Club au sein d'une organisation."""
    __tablename__ = "club"

    id = db.Column(db.String(50), primary_key=True)
    nom = db.Column(db.String(120), nullable=False)
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=False)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)
    description = db.Column(db.Text, nullable=True)


class Team(db.Model):
    """Équipe dans un club."""
    __tablename__ = "team"

    id = db.Column(db.String(50), primary_key=True)
    nom = db.Column(db.String(120), nullable=False)
    sport = db.Column(db.String(50), nullable=False, default="tennis")
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=True)
    club_id = db.Column(db.String(50), db.ForeignKey("club.id"), nullable=True)
    entraîneur_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=True)
    athlètes = db.relationship("AthleteProfile", backref="équipe", lazy="dynamic")


class AthleteProfile(db.Model):
    """Profil d'athlète étendu."""
    __tablename__ = "athlete_profile"

    id = db.Column(db.String(50), primary_key=True)
    user_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=True)
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=False)
    club_id = db.Column(db.String(50), db.ForeignKey("club.id"), nullable=True)
    équipe_id = db.Column(db.String(50), db.ForeignKey("team.id"), nullable=True)

    nom_complet = db.Column(db.String(120), nullable=False)
    date_de_naissance = db.Column(db.Date, nullable=True)
    taille = db.Column(db.Float, nullable=True)  # en cm
    poids = db.Column(db.Float, nullable=True)  # en kg
    sport = db.Column(db.String(50), nullable=False, default="tennis")
    position = db.Column(db.String(50), nullable=True)  # "droitier", "gaucher" pour tennis
    niveau = db.Column(db.String(30), nullable=True)    # débutant, intermédiaire, avancé, compétition
    entraineur_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=True)
    profil_photo = db.Column(db.String(200), nullable=True)
    date_inscription = db.Column(db.DateTime, default=datetime.utcnow)

    organisation = db.relationship("Organization", backref="athlètes", lazy="select")
    club = db.relationship("Club", backref="athlètes", lazy="select")
    entraineur = db.relationship("User", backref="athlètes_encadrés", lazy="select", foreign_keys="AthleteProfile.entraineur_id")


# --- Modèles d'analyse et de partage ---

class Analysis(db.Model):
    """Enregistrement d'une analyse dans la BDD."""
    __tablename__ = "analysis"

    id = db.Column(db.String(50), primary_key=True)
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=False)
    athlete_id = db.Column(db.String(50), db.ForeignKey("athlete_profile.id"), nullable=True)
    coach_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=False)
    titre = db.Column(db.String(120), nullable=False, default="Service sans nom")
    mode = db.Column(db.String(20), nullable=False, default="vues")
    etat = db.Column(db.String(20), nullable=False, default="en_cours")
    taille_cm = db.Column(db.Float, nullable=True)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)
    terminé_le = db.Column(db.DateTime, nullable=True)
    vidéos_json = db.Column(db.Text, nullable=False, default="[]")

    athlete = db.relationship("AthleteProfile", backref="analyses", lazy="select")
    coach = db.relationship("User", backref="analyses", lazy="select")


class AnalysisShare(db.Model):
    """Partage d'une analyse avec un utilisateur."""
    __tablename__ = "analysis_share"

    id = db.Column(db.String(50), primary_key=True)
    analysis_id = db.Column(db.String(50), db.ForeignKey("analysis.id"), nullable=False)
    user_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=False)
    permissions = db.Column(db.JSON, nullable=False, default={"view": True, "comment": False, "review": False, "export": False})
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)
    révoqué_le = db.Column(db.DateTime, nullable=True)


class InvitationToken(db.Model):
    """Token d'invitation pour rejoindre une organisation."""
    __tablename__ = "invitation_token"

    id = db.Column(db.String(50), primary_key=True)
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=False)
    rôle_ciblé = db.Column(db.String(20), nullable=False)  # "club_admin", "coach", "athlete"
    email_cible = db.Column(db.String(120), nullable=True)
    token = db.Column(db.String(128), nullable=False)  # hash stocké
    expiré_le = db.Column(db.DateTime, nullable=False)
    utilisé_le = db.Column(db.DateTime, nullable=True)
    révoqué_le = db.Column(db.DateTime, nullable=True)


class AuditLog(db.Model):
    """Journal d'activité pour la conformité et le dépannage."""
    __tablename__ = "audit_log"

    id = db.Column(db.String(50), primary_key=True, default=lambda: str(uuid_mod.uuid4())[:8])
    utilisateur_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=True)
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=True)
    action = db.Column(db.String(100), nullable=False)
    ressource_type = db.Column(db.String(50), nullable=False)
    ressource_id = db.Column(db.String(50), nullable=True)
    résultat = db.Column(db.String(20), nullable=True)
    détails = db.Column(db.Text, nullable=True)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)


# --- Abonnements, quotas, tokens et notifications (phase SaaS) ---

class Subscription(db.Model):
    """Abonnement d'une organisation. Une seule souscription active par organisation."""
    __tablename__ = "subscription"

    id = db.Column(db.String(50), primary_key=True, default=lambda: str(uuid_mod.uuid4())[:8])
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=False, unique=True)
    plan = db.Column(db.String(20), nullable=False, default="gratuit")
    statut = db.Column(db.String(20), nullable=False, default="active")  # active, essai, expirée, annulée
    début = db.Column(db.DateTime, default=datetime.utcnow)
    fin = db.Column(db.DateTime, nullable=True)
    jours_essai = db.Column(db.Integer, default=14)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)

    organisation = db.relationship("Organization", backref="abonnement", lazy="select")


class UsageEvent(db.Model):
    """Une ligne par analyse consommée : sert au quota et à la facturation."""
    __tablename__ = "usage_event"

    id = db.Column(db.String(50), primary_key=True, default=lambda: str(uuid_mod.uuid4())[:8])
    organisation_id = db.Column(db.String(50), db.ForeignKey("organization.id"), nullable=False)
    utilisateur_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=True)
    analyse_id = db.Column(db.String(50), nullable=True)
    type = db.Column(db.String(30), default="analyse")
    minutes_video = db.Column(db.Float, default=0.0)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow, index=True)


class FeatureFlag(db.Model):
    """Remplace (ou complète) ``FEATURE_AVAILABILITY`` en base, modifiable par l'admin."""
    __tablename__ = "feature_flag"

    cle = db.Column(db.String(60), primary_key=True)
    statut = db.Column(db.String(30), nullable=False, default="COMING_SOON")
    description = db.Column(db.Text, nullable=True)
    catégorie = db.Column(db.String(30), nullable=True)
    mis_a_jour_le = db.Column(db.DateTime, default=datetime.utcnow)


class PasswordResetToken(db.Model):
    __tablename__ = "password_reset_token"

    id = db.Column(db.String(50), primary_key=True, default=lambda: str(uuid_mod.uuid4())[:8])
    user_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=False)
    token_hash = db.Column(db.String(128), nullable=False)
    expiration = db.Column(db.DateTime, nullable=False)
    utilisé_le = db.Column(db.DateTime, nullable=True)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)


class EmailVerificationToken(db.Model):
    __tablename__ = "email_verification_token"

    id = db.Column(db.String(50), primary_key=True, default=lambda: str(uuid_mod.uuid4())[:8])
    user_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=False)
    token_hash = db.Column(db.String(128), nullable=False)
    expiration = db.Column(db.DateTime, nullable=False)
    utilisé_le = db.Column(db.DateTime, nullable=True)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)


class Notification(db.Model):
    __tablename__ = "notification"

    id = db.Column(db.String(50), primary_key=True, default=lambda: str(uuid_mod.uuid4())[:8])
    user_id = db.Column(db.String(120), db.ForeignKey("user.id"), nullable=False)
    titre = db.Column(db.String(120), nullable=False)
    message = db.Column(db.Text, nullable=True)
    type = db.Column(db.String(30), default="info")
    lu = db.Column(db.Boolean, default=False)
    lien = db.Column(db.String(200), nullable=True)
    créé_le = db.Column(db.DateTime, default=datetime.utcnow)


# --- Classe d'utilisateur fictif pour flask-login ---

class UserSimple(UserMixin):
    """User fictif pour flask-login."""
    def __init__(self, user_id):
        self.id = user_id
        if user_id in USERS_DB:
            data = USERS_DB[user_id]
            self.role = data.get("role", "athlete")
            self.club_id = data.get("club_id", "")
        else:
            self.role = "athlete"
            self.club_id = ""

    def defined_role(self):
        """Rôle principal, compatibilité avec le décorateur role_requis."""
        return self.role


# --- Fonctions d'initialisation ---

def init_app_auth(app):
    """Initialise l'authentification et la base de données sur l'app Flask existant.

    Idempotent : peut être appelé plusieurs fois (import de `app`, script de test, ...).
    """
    if "sqlalchemy" not in app.extensions:
        db.init_app(app)

    with app.app_context():
        # Créer le dossier data s'il n'existe pas
        os.makedirs(os.path.join(os.path.dirname(os.path.abspath(__file__)), "data"), exist_ok=True)

        # Chemin de la base de données SQLAlchemy
        db_path = os.environ.get("SPOVIO_DB") or os.path.join(
            os.path.dirname(os.path.abspath(__file__)), "data", "spovio.db")
        db_path = "sqlite:///" + db_path.replace(os.sep, "/")
        app.config["SQLALCHEMY_DATABASE_URI"] = db_path

        # Créer toutes les tables (migration simplifiée pour le démarrage)
        db.create_all()
        _migrer_colonnes()

        # Comptes de démonstration : désactivés en production.
        demo = os.environ.get("SPOVIO_ENV", "development").lower() != "production"
        admin_email = os.environ.get("SPOVIO_ADMIN_EMAIL", "admin@spovio.local").strip().lower()
        admin_pwd = os.environ.get("SPOVIO_ADMIN_PASSWORD", "admin123")

        if not any(u.get("role") == "super_admin" for u in USERS_DB.values()):
            pwd_hash = bcrypt.hashpw(admin_pwd.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
            USERS_DB[admin_email] = {"password_hash": pwd_hash, "role": "super_admin", "club_id": ""}

        if demo and "coach@spovio.local" not in USERS_DB:
            pwd_hash = bcrypt.hashpw("coach123".encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
            USERS_DB["coach@spovio.local"] = {
                "password_hash": pwd_hash,
                "role": "coach",
                "club_id": "club-default",
            }

        # S'assurer qu'au moins une Organisation existe par défaut
        if not Organization.query.first():
            org = Organization(id="org-default", nom="Plateforme SPOVIO")
            db.session.add(org)

        # S'assurer qu'un Club par défaut existe
        if not Club.query.first():
            club = Club(id="club-default", nom="Club par défaut", organisation_id="org-default")
            db.session.add(club)

        # S'assurer qu'un Membership par défaut existe pour l'admin
        if not Membership.query.filter_by(user_id=admin_email).first():
            db.session.add(Membership(
                user_id=admin_email, organisation_id="org-default", role="super_admin"))

        db.session.commit()

        # Migrer les anciens users de USERS_DB vers la BDD si nécessaire.
        # L'identifiant stable est l'e-mail : les rôles, analyses et séances l'utilisent.
        for email, data in USERS_DB.items():
            user = User.query.filter_by(email=email).first()
            if not user:
                user = User(id=email, email=email, actif=True)
                user.password_hash = data["password_hash"]   # déjà haché (bcrypt)
                db.session.add(user)
                db.session.flush()
                db.session.add(Membership(
                    user_id=email, organisation_id="org-default", role=data.get("role", "athlete")))
            elif user.id != email:
                ancien = user.id
                user.id = email
                _renommer_utilisateur(ancien, email)

        # Abonnement gratuit par défaut (14 jours d'essai).
        try:
            from abonnements import abonnement_de
            abonnement_de("org-default")
        except Exception:
            pass  # l'import tardif évite un cycle ; la route le créera si besoin

        db.session.commit()
        _sauver_utilisateurs()


def _migrer_colonnes():
    """Ajoute les colonnes manquantes aux tables existantes (SQLite sans Alembic).

    ``db.create_all()`` ne modifie pas les tables déjà présentes : sans cette étape,
    une base créée avant l'ajout de ``email_verifie``/``niveau``/... fait échouer
    toutes les requêtes ORM avec « no such column ». Les données existantes sont
    préservées (ALTER TABLE ADD COLUMN).
    """
    from sqlalchemy import inspect as sa_inspect

    inspecteur = sa_inspect(db.engine)
    existing = set(inspecteur.get_table_names())
    for table in db.metadata.sorted_tables:
        if table.name not in existing:
            continue
        deja = {c["name"] for c in inspecteur.get_columns(table.name)}
        for colonne in table.columns:
            if colonne.name in deja:
                continue
            try:
                type_sql = colonne.type.compile(dialect=db.engine.dialect)
                db.session.execute(db.text(
                    f'ALTER TABLE "{table.name}" ADD COLUMN "{colonne.name}" {type_sql}'))
                db.session.commit()
            except Exception:
                db.session.rollback()


def _renommer_utilisateur(ancien, nouveau):
    """Réaligne toutes les clés étrangères pointant sur un ancien ID utilisateur."""
    from sqlalchemy import inspect as sa_inspect

    for table in sa_inspect(db.engine).get_table_names():
        colonnes = {c["name"] for c in sa_inspect(db.engine).get_columns(table)}
        cible = next((c for c in ("user_id", "utilisateur_id", "coach_id", "entraineur_id",
                                  "entraîneur_id") if c in colonnes), None)
        if not cible:
            continue
        try:
            db.session.execute(
                db.text(f"UPDATE {table} SET {cible} = :nouveau WHERE {cible} = :ancien"),
                dict(nouveau=nouveau, ancien=ancien),
            )
        except Exception:
            pass


def set_app_ref(app_ref):
    """Placeholder - gardé pour compatibilité future."""
    pass


def register_auth_routes(app):
    """Enregistre les routes de connexion/déconnexion dans l'app Flask."""

    @app.post("/api/connexion")
    def connexion():
        """Connexion : {email, password}. Retourne {ok, user_id, role, club_id}."""
        data = request.get_json(force=True, silent=True) or {}
        email = data.get("email", "").strip().lower()
        password = data.get("password", "").strip()
        if email not in USERS_DB:
            return jsonify(ok=False, erreur="Utilisateur inconnu"), 401
        if not bcrypt.checkpw(password.encode("utf-8"), USERS_DB[email]["password_hash"].encode("utf-8")):
            return jsonify(ok=False, erreur="Mot de passe incorrect"), 401
        user = UserSimple(email)
        login_user(user)
        return jsonify(ok=True, user_id=user.id, role=user.role, club_id=user.club_id, email=email)

    @app.post("/api/deconnexion")
    def deconnexion():
        """Déconnexion."""
        logout_user()
        return jsonify(ok=True)

    @app.get("/api/utilisateur")
    def utilisateur():
        """Infos utilisateur courant."""
        if current_user and current_user.is_authenticated:
            return jsonify(ok=True, user_id=current_user.id, email=current_user.id,
                           role=current_user.role, club_id=current_user.club_id)
        return jsonify(ok=False, erreur="Non connecté"), 401

    @app.post("/api/inscription")
    def inscription():
        """Crée un compte athlete et connecte l'utilisateur (pour changer de compte)."""
        data = request.get_json(force=True, silent=True) or {}
        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            return jsonify(ok=False, erreur="Adresse e-mail invalide"), 400
        if len(password) < 8:
            return jsonify(ok=False, erreur="Mot de passe : au moins 8 caractères"), 400
        role = str(data.get("role", "athlete")).strip().lower()
        if role not in ("athlete", "coach"):
            return jsonify(ok=False, erreur="Type de compte invalide"), 400
        if email in USERS_DB:
            return jsonify(ok=False, erreur="Cette adresse e-mail existe déjà"), 409

        pwd_hash = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        USERS_DB[email] = {"password_hash": pwd_hash, "role": role, "club_id": ""}
        _sauver_utilisateurs()
        try:
            user = User(email=email, actif=True)
            user.password_hash = pwd_hash
            db.session.add(user)
            db.session.flush()
            db.session.add(Membership(user_id=user.id, organisation_id="org-default", role=role))
            db.session.commit()
        except Exception:
            db.session.rollback()   # l auth en mémoire reste utilisable même si la BDD échoue

        login_user(UserSimple(email))
        return jsonify(ok=True, user_id=email, email=email, role=role, club_id="")

    @app.get("/api/features")
    def lister_features():
        """Retourne la configuration de disponibilité de toutes les fonctionnalités."""
        config = dict(FEATURE_AVAILABILITY)
        try:
            from base_donnees import FeatureFlag
            for f in FeatureFlag.query.all():
                config[f.cle] = dict(statut=f.statut, catégorie=f.catégorie or "",
                                     description=f.description or "")
        except Exception:
            pass
        return jsonify(ok=True, features=config,
                       demo_mode=os.environ.get("SPOVIO_ENV", "development").lower() != "production")


# Helper: vérifier le rôle dans les routes
def role_requis(roles_acceptes):
    """Décorateur simplifié pour les routes Flask."""
    def decorator(f):
        def wrapper(*args, **kwargs):
            if not current_user or not current_user.is_authenticated:
                return jsonify(erreur="Non connecté"), 401
            if current_user.defined_role() not in roles_acceptes:
                return jsonify(erreur="Droit insuffisant"), 403
            return f(*args, **kwargs)
        wrapper.__name__ = f.__name__
        return wrapper
    return decorator


# Exporter pour utilisation dans app.py
__all__ = ["init_app_auth", "set_app_ref", "register_auth_routes", "role_requis", "USERS_DB", "UserSimple", "db", "User", "Membership", "Organization", "Club", "Team", "AthleteProfile", "Analysis", "AnalysisShare", "InvitationToken", "AuditLog"]