"""Serveur Flask : séances d'analyse (plusieurs vues ou plusieurs services), historique daté sur disque.

Concurrence : toutes les lectures et mutations de SESSIONS passent par LOCK (RLock).
Les routes qui répondent pendant une analyse travaillent sur un instantané (deepcopy),
pour qu'une analyse en cours ne puisse jamais faire échouer un GET. Les analyses
lourdes sont sérialisées par TRAVAIL (un seul pipeline à la fois : le calcul de pose
sature déjà un cœur, et deux analyses en parallèle font exploser la mémoire).
"""

import os
import re
import json
import time
import uuid
import shutil
import tempfile
import threading
import copy
import logging
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory, Response, stream_with_context, g
from flask_cors import CORS
from werkzeug.exceptions import HTTPException, RequestEntityTooLarge
from flask_login import LoginManager, current_user
from constantes import json_propre

from securite import (erreur, erreur_standard, scope_organisation, exige_roles, dans_organisation,
                      session_visible, audit, verifier_connexion as _verif_connexion,
                      enregistrer_tentative, enregistrer_echec, reinitialiser_echec)
from abonnements import verifier_quota, consommer as consommer_quota, organisation_courante
from routes_saas import register_saas_routes

# Authentification simple - routes à enregistrer dans l'app Flask
from base_donnees import (init_app_auth, register_auth_routes, USERS_DB, UserSimple,
                          db, User, Membership, Organization, AthleteProfile, Analysis,
                          FEATURE_AVAILABILITY)

# Flask app création
app = Flask(__name__)
ENV = os.environ.get("SPOVIO_ENV", "development").lower()
_secret = os.environ.get("SPOVIO_SECRET_KEY")
if ENV == "production" and not _secret:
    raise RuntimeError("SPOVIO_SECRET_KEY est obligatoire en production.")
app.secret_key = _secret or "spovio-dev-secret-key-change-in-prod"
app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///" + os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "spovio.db")
ORIGINES = [o.strip() for o in os.environ.get(
    "SPOVIO_ORIGINES",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"
).split(",") if o.strip()]
CORS(app, resources={r"/api/*": {"origins": ORIGINES}}, supports_credentials=True)

# DATA : dossier des séances. SPOVIO_DATA le déplace (tests, disque externe).
DATA = os.path.abspath(os.environ.get("SPOVIO_DATA") or
                       os.path.join(os.path.dirname(os.path.abspath(__file__)), "data"))
app.config["SPOVIO_DATA_DIR"] = DATA
os.makedirs(DATA, exist_ok=True)

MAX_OCTETS = int(os.environ.get("SPOVIO_MAX_UPLOAD_MO", "2048")) * 1024 * 1024
MAX_FICHIERS = int(os.environ.get("SPOVIO_MAX_FICHIERS", "4"))
DUREE_MAX_S = float(os.environ.get("SPOVIO_DUREE_MAX_S", "1800"))
EXTENSIONS = {".mp4", ".m4v", ".mov", ".avi", ".mkv", ".webm", ".mts", ".m2ts", ".3gp"}
app.config["MAX_CONTENT_LENGTH"] = MAX_OCTETS

SESSIONS = {}                      # sid -> meta (dict), sauvegardé dans data/<sid>/meta.json
LOCK = threading.RLock()           # protège SESSIONS ET les fichiers meta.json
TRAVAIL = threading.Semaphore(1)   # un seul pipeline lourd à la fois
log = app.logger
log.setLevel(logging.INFO)

# Initialiser la base d'authentification (admin par défaut, tables SQLAlchemy)
init_app_auth(app)

# Enregistrer les routes d'authentification
register_auth_routes(app)

# Configuration de Flask-Login
login_manager = LoginManager()
login_manager.init_app(app)
login_manager.login_view = None

# Charger user depuis la base en mémoire
@login_manager.user_loader
def load_user(user_id):
    if user_id in USERS_DB:
        return UserSimple(user_id)
    return None


# Routes SaaS (comptes, invitations, abonnements, audit, notifications, partages)
register_saas_routes(app)


# ---------------------------------------------------------------- anti brute-force / connexion
@app.before_request
def _garde_connexion():
    if request.path == "/api/connexion" and request.method == "POST":
        email = str((request.get_json(silent=True) or {}).get("email", "")).strip().lower()
        refus = _verif_connexion(email)
        if refus:
            return erreur(*refus)
        enregistrer_tentative()


@app.after_request
def _suivi_connexion(reponse):
    if request.path == "/api/connexion" and request.method == "POST":
        email = str((request.get_json(silent=True) or {}).get("email", "")).strip().lower()
        if reponse.status_code == 200:
            reinitialiser_echec(email)
        elif reponse.status_code == 401:
            enregistrer_echec(email)
    return reponse


# ---- Utilisateurs en mémoire (gérés par base_donnees) ----
# Voir base_donnees.py pour USERS_DB, UserSimple, etc.

# ---- Protocole d'authentification simplifié (formulaire POST /api/connexion) ----
# Déjà enregistré via register_auth_routes(app) dans base_donnees.py

# Helper: vérifier si l'utilisateur courant a le droit d'agir
def checker_droit(action_nom, ressource_id=None):
    """Retourne True si current_user a le permission."""
    if not current_user or not current_user.is_authenticated:
        return False
    # Super admin passe toujours
    if current_user.role == "super_admin":
        return True
    # Pour l'instant on accepte tout utilisateur connecté pour les démos
    return current_user.is_authenticated


# Rendre le checker disponible dans les templates (si Jinja est utilisé)
app.jinja_env.globals.update(checker_droit=checker_droit)

# ---- Fin authentification ----

# ---------------------------------------------------------------- disque / état
def sauver(sid):
    """Écrit meta.json de façon atomique (jamais de fichier à moitié écrit)."""
    with LOCK:
        m = SESSIONS.get(sid)
        if m is None:
            return
        d = os.path.join(DATA, sid)
        os.makedirs(d, exist_ok=True)
        tmp = os.path.join(d, "meta.json.tmp")
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(m, fh, ensure_ascii=False, indent=1, allow_nan=False)
        os.replace(tmp, os.path.join(d, "meta.json"))


def charger():
    """Recharge les séances du disque et solde celles interrompues par un arrêt du serveur."""
    if not os.path.isdir(DATA):
        return
    for sid in sorted(os.listdir(DATA)):
        p = os.path.join(DATA, sid, "meta.json")
        if not os.path.isfile(p):
            continue
        try:
            with open(p, encoding="utf-8") as fh:
                m = json.load(fh)
            change = False
            # Migration : les séances créées avant le multi-tenant appartiennent à l'admin.
            if not m.get("proprietaire_id"):
                m["proprietaire_id"] = os.environ.get("SPOVIO_ADMIN_EMAIL", "admin@spovio.local")
                m["organisation_id"] = m.get("organisation_id") or "org-default"
                m["athlete_id"] = m.get("athlete_id")
                change = True
            if m.get("etat") == "en cours":
                m["etat"] = "interrompu"
                change = True
            for v in m.get("videos", []):
                if v.get("etat") in ("en cours", "en attente"):
                    v["etat"] = "interrompu"
                    change = True
            with LOCK:
                SESSIONS[sid] = m
            if change:
                sauver(sid)                     # ne pas laisser « en cours » sur le disque
        except Exception:
            log.exception("séance illisible, ignorée : %s", p)


def instantane(sid):
    """Copie figée d'une séance : les routes ne lisent jamais l'objet en cours de mutation."""
    with LOCK:
        m = SESSIONS.get(sid)
        return copy.deepcopy(m) if m is not None else None


def etat_seance(m):
    """État agrégé d'une séance, recalculé après chaque changement d'entrée."""
    etats = [v.get("etat") for v in m.get("videos", [])]
    if any(e in ("en cours", "en attente") for e in etats):
        return "en cours"
    if any(e == "terminé" for e in etats):
        return "terminé"
    if any(e == "interrompu" for e in etats):
        return "interrompu"
    return "erreur"


def resume(m):
    thumb = None
    for v in m["videos"]:
        if v["etat"] == "terminé":
            thumb = f"/files/{m['id']}/{v['id']}/etape_6.jpg"
            break
    return dict(id=m["id"], nom=m["nom"], date=m["date"], taille_cm=m.get("taille_cm"), etat=m["etat"], thumb=thumb,
                mode=m.get("mode", "vues"), vues=[dict(label=v["label"], etat=v["etat"]) for v in m["videos"]])


def avancement(m):
    """Version légère d'une séance, pour le flux SSE de progression (sans resultat.json)."""
    return dict(id=m["id"], nom=m["nom"], date=m["date"], taille_cm=m.get("taille_cm"), etat=m["etat"],
                mode=m.get("mode", "vues"),
                videos=[dict(id=v["id"], label=v["label"], fichier=v["fichier"], etat=v["etat"],
                             etape=v.get("etape", ""), progression=v.get("progression", 0.0),
                             erreur=v.get("erreur")) for v in m.get("videos", [])])


def detail(m):
    out = dict(m)
    out["videos"] = []
    for v in m["videos"]:
        v = dict(v)
        if v["etat"] == "terminé":
            try:
                with open(os.path.join(DATA, m["id"], v["id"], "resultat.json"), encoding="utf-8") as fh:
                    # nettoyage à la lecture : une ancienne analyse peut contenir NaN
                    v["resultat"] = json_propre(json.load(fh))
            except Exception:
                log.exception("résultat illisible : %s/%s", m["id"], v["id"])
                v["etat"] = "erreur"
                v["erreur"] = "résultat introuvable"
        out["videos"].append(v)
    return out


# ---------------------------------------------------------------- validation des fichiers
def _extension(nom):
    ext = os.path.splitext(nom or "")[1].lower()
    return ext if ext in EXTENSIONS else None


def _sonder(chemin):
    """Métadonnées de la vidéo (durée, taille) sans la décoder entièrement."""
    import cv2                                        # import tardif : démarrage du serveur rapide
    cap = cv2.VideoCapture(chemin)
    try:
        if not cap.isOpened():
            return None
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
        n = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        return dict(fps=fps, images=int(n),
                    hauteur=int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0),
                    largeur=int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0),
                    duree=(n/fps if fps > 0 else 0.0))
    finally:
        cap.release()


def _verifier_video(chemin, nom):
    info = _sonder(chemin)
    if info is None:
        raise ValueError(f"{nom} : fichier vidéo illisible (format non pris en charge par OpenCV).")
    if info["hauteur"] and info["hauteur"] < 180:
        raise ValueError(f"{nom} : vidéo trop petite ({info['hauteur']} px de haut) pour mesurer une posture.")
    if info["duree"] and info["duree"] < 0.5:
        raise ValueError(f"{nom} : vidéo trop courte ({info['duree']:.1f} s).")
    if info["duree"] and info["duree"] > DUREE_MAX_S:
        raise ValueError(f"{nom} : vidéo trop longue ({info['duree']/60:.0f} min, maximum "
                         f"{DUREE_MAX_S/60:.0f} min). Coupe-la avant de l'envoyer.")
    return info


def _lier(src, dst):
    """Hardlink quand c'est possible (même volume), copie sinon.

    Plusieurs services d'un même enregistrement partagent ainsi UNE seule copie
    de la vidéo source sur le disque, au lieu d'une copie par service.
    """
    try:
        if os.path.exists(dst):
            os.remove(dst)
        os.link(src, dst)
    except OSError:
        shutil.copy(src, dst)


def _abandonner(sid):
    with LOCK:
        SESSIONS.pop(sid, None)
    shutil.rmtree(os.path.join(DATA, sid), ignore_errors=True)


# ---------------------------------------------------------------- API
@app.get("/api/ping")
def ping():
    return jsonify(ok=True)


@app.get("/api/admin/dashboard")
@scope_organisation
@exige_roles("super_admin")
def tableau_admin():
    """Vue d'ensemble réservée au super administrateur."""
    with LOCK:
        sessions = [resume(copy.deepcopy(m)) for m in SESSIONS.values() if session_visible(m)]
    sessions.sort(key=lambda s: s["date"], reverse=True)

    utilisateurs = []
    for u in User.query.order_by(User.email).all():
        mems = Membership.query.filter_by(user_id=u.id, actif=True).all()
        role = next((m.role for m in mems if m.role == "super_admin"), None)
        utilisateurs.append(dict(id=u.id, email=u.email, actif=bool(u.actif),
                                 role=role or (mems[0].role if mems else "athlete"),
                                 organisations=[m.organisation_id for m in mems],
                                 dernier_connexion=u.dernier_connexion.isoformat() if u.dernier_connexion else None))
    organisations = [dict(id=o.id, nom=o.nom, description=o.description,
                          membres=Membership.query.filter_by(organisation_id=o.id, actif=True).count())
                     for o in Organization.query.order_by(Organization.nom).all()]
    return jsonify(ok=True,
                   stats=dict(utilisateurs=len(utilisateurs), organisations=len(organisations),
                              memberships=Membership.query.count(), analyses=Analysis.query.count(),
                              sessions=len(sessions)),
                   utilisateurs=utilisateurs, organisations=organisations,
                   fonctionnalites=FEATURE_AVAILABILITY, sessions=sessions[:10],
                   abonnement=_resume_abonnement())


@app.get("/api/coach/dashboard")
@scope_organisation
@exige_roles("coach", "club_admin")
def tableau_coach():
    """Espace entraîneur : athlètes suivis, analyses et séances de son périmètre."""
    with LOCK:
        sessions = [resume(copy.deepcopy(m)) for m in SESSIONS.values() if session_visible(m)]
    sessions.sort(key=lambda s: s["date"], reverse=True)

    orgs = getattr(g, "org_ids", None)
    athletes = []
    for u in User.query.order_by(User.email).all():
        mem = Membership.query.filter_by(user_id=u.id, role="athlete", actif=True).first()
        if mem is None or (orgs is not None and mem.organisation_id not in orgs):
            continue
        profil = AthleteProfile.query.filter_by(user_id=u.id).first()
        if getattr(g, "role") == "coach" and (not profil or profil.entraineur_id != g.user_id):
            continue
        athletes.append(dict(email=u.email, actif=bool(u.actif), organisation=mem.organisation_id,
                             nom=profil.nom_complet if profil else None,
                             taille=profil.taille if profil else None,
                             sport=profil.sport if profil else "tennis"))
    analyses = [dict(id=a.id, titre=a.titre, mode=a.mode, etat=a.etat,
                     date=a.créé_le.isoformat(timespec="seconds") if a.créé_le else None)
                for a in Analysis.query.order_by(Analysis.créé_le.desc()).limit(10)]
    return jsonify(ok=True,
                   stats=dict(athletes=len(athletes), analyses=len(analyses), sessions=len(sessions)),
                   athletes=athletes, analyses=analyses,
                   fonctionnalites=FEATURE_AVAILABILITY, sessions=sessions[:10],
                   abonnement=_resume_abonnement())


def _resume_abonnement():
    from abonnements import resume as resume_abonnement
    try:
        return resume_abonnement(organisation_courante())
    except Exception:
        return None


@app.post("/api/sessions")
@scope_organisation
def creer():
    org = organisation_courante()
    refus_quota = verifier_quota(org)
    if refus_quota:
        return erreur(*refus_quota)

    fichiers = [f for f in request.files.getlist("videos") if f.filename]
    if not fichiers:
        return erreur("VALIDATION", "Aucune vidéo reçue", 400)
    if len(fichiers) > MAX_FICHIERS:
        return erreur("VALIDATION", f"{MAX_FICHIERS} vidéos maximum par analyse", 400)
    for f in fichiers:
        if _extension(f.filename) is None:
            return erreur("VALIDATION", f"{f.filename} : format non pris en charge "
                                        f"({', '.join(sorted(EXTENSIONS))})", 400)

    labels, crops = request.form.getlist("labels"), request.form.getlist("crops")
    debuts, fins = request.form.getlist("debuts"), request.form.getlist("fins")

    def borne(liste, i):
        """Seconde choisie par l'utilisateur, ou None si la case est vide."""
        if i >= len(liste) or liste[i].strip() == "":
            return None
        try:
            v = float(liste[i])
        except ValueError:
            return None
        return max(0.0, round(v, 3))

    # une seule vidéo + plusieurs coupes = plusieurs services du même enregistrement,
    # envoyés une seule fois ; mode=comparaison = un joueur par fichier, à mettre en regard ;
    # sinon une entrée par fichier (plusieurs caméras du même service).
    if len(fichiers) == 1 and len(debuts) > 1:
        mode = "services"
    elif (request.form.get("mode") or "") == "comparaison":
        mode = "comparaison"
    else:
        mode = "vues"
    entrees = max(len(fichiers), len(debuts)) if mode == "services" else len(fichiers)

    try:
        taille = float(request.form.get("taille_cm", ""))
    except ValueError:
        taille = None
    if taille is not None and not 120 <= taille <= 230:
        return erreur("VALIDATION", "Taille du joueur : entre 120 et 230 cm", 400)
    if taille is None:
        return erreur("VALIDATION",
                      "Renseigne la taille du joueur (120 à 230 cm) : elle calibre les mesures en mètres.", 400)

    coupes = []
    for i in range(entrees):
        d0, d1 = borne(debuts, i), borne(fins, i)
        if d0 is not None and d1 is not None and d1 - d0 < 0.5:
            return jsonify(erreur=f"{fichiers[0].filename if mode == 'services' else fichiers[i].filename} : "
                                  "garde au moins une demi-seconde entre le début et la fin"), 400
        coupes.append((d0, d1))

    garder = request.form.get("garder_temps", "1") == "1"
    athlete_form = request.form.get("athlete_id") or None
    athlete_row = AthleteProfile.query.get(athlete_form) if athlete_form else None
    athlete_id = athlete_row.id if athlete_row else None
    sid = uuid.uuid4().hex[:8]
    now = datetime.now()
    m = dict(id=sid, nom=(request.form.get("nom") or "").strip() or "Service sans nom",
             date=now.isoformat(timespec="seconds"), etat="en cours", garder_temps=garder,
             taille_cm=taille, mode=mode, videos=[],
             proprietaire_id=g.user_id, organisation_id=org, athlete_id=athlete_id)
    os.makedirs(os.path.join(DATA, sid))
    infos, videos = {}, []
    try:
        for i in range(entrees):
            f = fichiers[0] if mode == "services" else fichiers[i]
            vid = f"v{i+1}"
            d = os.path.join(DATA, sid, vid)
            os.makedirs(d)
            ext = _extension(f.filename)
            chemin = os.path.join(d, "brute" + ext)
            if mode == "services" and i > 0:
                _lier(os.path.join(DATA, sid, "v1", "brute" + ext), chemin)   # même source, une seule copie
                info = infos[0]
            else:
                f.save(chemin)
                info = infos[i] = _verifier_video(chemin, f.filename)
            d0, d1 = coupes[i]
            if d0 is not None and info["duree"] and d0 >= info["duree"] - 0.05:
                raise ValueError(f"{f.filename} : le début ({d0:.2f} s) dépasse la durée de la vidéo "
                                 f"({info['duree']:.1f} s)")
            if d1 is not None and info["duree"]:
                d1 = min(d1, round(info["duree"], 3))
            if d0 is not None and d1 is not None and d1 - d0 < 0.5:
                raise ValueError(f"{f.filename} : garde au moins une demi-seconde entre le début et la fin")

            lab = (labels[i] if i < len(labels) else "auto") or "auto"
            if mode == "services":
                label, auto = f"Service {i+1}", False
            elif mode == "comparaison":
                # « Lina Chedli_Deuce T_vue1-gauche.mp4 » -> « Lina Chedli_Deuce T »
                base = os.path.splitext(os.path.basename(f.filename))[0]
                label, auto = (re.split(r"_vue\s*\d*", base, flags=re.I)[0].strip() or base), False
            else:
                label, auto = ("Vue (auto)" if lab == "auto" else lab), (lab == "auto")
            videos.append(dict(id=vid, fichier=f.filename, brute="brute" + ext, label=label, label_auto=auto,
                               crop=(crops[i] if i < len(crops) else "auto") or "auto", debut=d0, fin=d1,
                               etat="en attente", etape="En attente", progression=0.0, erreur=None))
    except Exception as e:
        _abandonner(sid)                     # aucun dossier vide ou partiel ne reste dans data/
        return erreur("VALIDATION", str(e), 400)

    m["videos"] = videos
    with LOCK:
        SESSIONS[sid] = m
    sauver(sid)
    try:
        db.session.add(Analysis(id=sid, organisation_id=org, athlete_id=athlete_id,
                                coach_id=g.user_id, titre=m["nom"], mode=mode,
                                etat="en_cours", taille_cm=taille,
                                vidéos_json=json.dumps([v["label"] for v in videos], ensure_ascii=False)))
        db.session.commit()
        consommer_quota(org, sid, g.user_id)
        audit("analyse_lancee", "analyse", sid, organisation_id=org)
    except Exception:
        db.session.rollback()
        log.exception("impossible d'enregistrer l'analyse %s en base", sid)
    threading.Thread(target=_travail, args=(sid,), daemon=True).start()
    return jsonify(ok=True, id=sid), 202


@app.post("/api/services")
@scope_organisation
def reperer():
    """Repère les services d'une vidéo qui en contient plusieurs (balayage rapide, sans analyse)."""
    f = request.files.get("video")
    if not f or not f.filename:
        return jsonify(erreur="Aucune vidéo reçue"), 400
    if _extension(f.filename) is None:
        return jsonify(erreur="Format de vidéo non pris en charge"), 400
    from pipeline import reperer_services
    d = tempfile.mkdtemp(prefix="spovio_")      # hors de data/ : un dossier = une séance
    chemin = os.path.join(d, "a" + _extension(f.filename))
    try:
        f.save(chemin)
        _verifier_video(chemin, f.filename)
        return jsonify(reperer_services(chemin))
    except Exception as e:
        log.exception("repérage impossible")
        return jsonify(erreur=f"Repérage impossible : {e}"), 500
    finally:
        shutil.rmtree(d, ignore_errors=True)


@app.post("/api/comparer")
@scope_organisation
def comparer():
    """Deux vidéos montrent-elles la même série, filmée de deux endroits ?"""
    fs = [f for f in request.files.getlist("videos") if f.filename]
    if len(fs) != 2:
        return jsonify(erreur="Il faut exactement deux vidéos à comparer"), 400
    for f in fs:
        if _extension(f.filename) is None:
            return jsonify(erreur=f"{f.filename} : format non pris en charge"), 400
    from pipeline import comparer_vues
    d = tempfile.mkdtemp(prefix="spovio_cmp_")
    try:
        chemins = []
        for i, f in enumerate(fs):
            p = os.path.join(d, f"v{i}" + _extension(f.filename))
            f.save(p)
            _verifier_video(p, f.filename)
            chemins.append(p)
        r = comparer_vues(*chemins)
        r["fichier_a"], r["fichier_b"] = fs[0].filename, fs[1].filename
        return jsonify(r)
    except Exception as e:
        log.exception("comparaison impossible")
        return jsonify(erreur=f"Comparaison impossible : {e}"), 500
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _separer_vues(sid):
    """Une vidéo contenant 2 caméras côte à côte devient 2 vues analysées séparément (gauche / droite)."""
    from pipeline import est_double
    with LOCK:
        m = SESSIONS.get(sid)
        if m is None or m.get("mode") in ("services", "comparaison"):
            return
        videos = list(m["videos"])
    for v in videos:
        d = os.path.join(DATA, sid, v["id"])
        try:
            double = v["crop"] == "auto" and est_double(os.path.join(d, v["brute"]))
        except Exception:
            log.exception("détection double vue impossible : %s/%s", sid, v["id"])
            double = False
        if not double:
            continue
        with LOCK:
            nid = f"v{len(m['videos'])+1}"
            nd = os.path.join(DATA, sid, nid)
            os.makedirs(nd)
            _lier(os.path.join(d, v["brute"]), os.path.join(nd, v["brute"]))
            v.update(crop="gauche", label="Vue gauche", label_auto=False)
            m["videos"].append(dict(v, id=nid, crop="droite", label="Vue droite", etat="en attente",
                                    etape="En attente", progression=0.0, erreur=None))
    sauver(sid)


def _decouper_services(sid):
    """Une vidéo qui contient plusieurs services devient une entrée par service.

    Fait côté serveur : l'analyse découpe toujours, que l'interface ait eu le temps de
    repérer les services ou non. Si une coupe a été demandée à la main, on n'y touche pas.
    """
    from pipeline import reperer_services
    with LOCK:
        m = SESSIONS.get(sid)
        if m is None or m.get("mode") == "services" or len(m["videos"]) != 1:
            return
        v = m["videos"][0]
        if v.get("debut") is not None or v.get("fin") is not None:
            return
        d = os.path.join(DATA, sid, v["id"])
        brute = os.path.join(d, v["brute"])
        v.update(etat="en cours", etape="Repérage des services", progression=0.01)
    svc = reperer_services(brute).get("services", [])
    if not svc:
        return
    with LOCK:
        v.update(debut=svc[0]["debut"], fin=svc[0]["fin"])
        if len(svc) == 1:                    # un seul service : on cadre dessus, c'est plus précis
            return
        m["mode"] = "services"
        v.update(label="Service 1", label_auto=False)
        for n, s in enumerate(svc[1:], start=2):
            nid = f"v{len(m['videos'])+1}"
            nd = os.path.join(DATA, sid, nid)
            os.makedirs(nd, exist_ok=True)
            _lier(brute, os.path.join(nd, v["brute"]))
            m["videos"].append(dict(v, id=nid, label=f"Service {n}", debut=s["debut"], fin=s["fin"],
                                    etat="en attente", etape="En attente", progression=0.0, erreur=None))
        nb = len(svc)
    log.info("séance %s : %s services repérés, une analyse pour chacun", sid, nb)
    sauver(sid)


def _cadrer_sur_le_service(sid):
    """Chaque entrée sans coupe manuelle est recadrée sur SON service.

    Les 8 étapes se détectent sur un service, pas sur une vidéo où le joueur attend
    avant et après. Vaut pour deux caméras du même service comme pour deux joueurs
    comparés : chaque vidéo est repérée séparément.
    """
    from pipeline import reperer_services
    with LOCK:
        m = SESSIONS.get(sid)
        if m is None or len(m["videos"]) < 2:      # une seule vidéo : déjà traitée plus haut
            return
        cibles = [dict(id=v["id"], label=v["label"], crop=v["crop"], brute=v["brute"],
                       debut=v.get("debut"), fin=v.get("fin")) for v in m["videos"]]
    for c in cibles:
        if c["debut"] is not None or c["fin"] is not None:
            continue
        chemin = os.path.join(DATA, sid, c["id"], c["brute"])
        with LOCK:
            v = next((w for w in m["videos"] if w["id"] == c["id"]), None)
            if v is not None:
                v.update(etat="en cours", etape="Repérage du service", progression=0.01)
        try:
            svc = reperer_services(chemin).get("services", [])
        except Exception:
            log.exception("repérage impossible : %s/%s", sid, c["id"])
            continue
        if svc:
            with LOCK:
                v = next((w for w in m["videos"] if w["id"] == c["id"]), None)
                if v is not None:
                    v.update(debut=svc[0]["debut"], fin=svc[0]["fin"])
            log.info("%s/%s (%s) : service repéré %s-%s s", sid, c["id"], c["label"],
                     svc[0]["debut"], svc[0]["fin"])
    sauver(sid)


def _travail(sid):
    from pipeline import analyser            # import tardif : le serveur démarre vite
    with TRAVAIL:                            # un seul pipeline à la fois (CPU + mémoire)
        with LOCK:
            m = SESSIONS.get(sid)
            if m is None:
                return
        for prep in (_separer_vues, _decouper_services, _cadrer_sur_le_service):
            try:
                prep(sid)
            except Exception:
                log.exception("préparation impossible : %s", sid)
        with LOCK:
            m = SESSIONS.get(sid)
            if m is None:
                return
            videos = list(m["videos"])
            garder, taille = m["garder_temps"], m.get("taille_cm")
        for v in videos:
            d = os.path.join(DATA, sid, v["id"])
            brute = os.path.join(d, v["brute"])

            def prog(etape, p, v=v):
                with LOCK:
                    v.update(etape=etape, progression=round(float(p), 3))

            try:
                with LOCK:
                    v.update(etat="en cours", erreur=None)
                res = analyser(brute, d, prog, v["crop"], garder, taille, v.get("debut"), v.get("fin"))
                with LOCK:
                    if v.get("label_auto"):          # nom de la vue deviné d'après la posture du joueur
                        nom = res["vue_auto"]
                        deja = [w["label"] for w in m["videos"] if w is not v]
                        v["label"] = nom if nom not in deja else f"{nom} ({sum(1 for x in deja if x.startswith(nom)) + 1})"
                    v.update(etat="terminé", etape="Terminé", progression=1.0, erreur=None)
            except Exception as e:
                log.exception("analyse impossible : %s/%s", sid, v["id"])
                with LOCK:
                    v.update(etat="erreur", etape="Erreur", erreur=str(e))
            sauver(sid)
        with LOCK:
            m = SESSIONS.get(sid)
            if m is not None:
                m["etat"] = etat_seance(m)
        sauver(sid)
        try:
            a = Analysis.query.get(sid)
            if a is not None:
                a.etat = m["etat"]
                a.terminé_le = datetime.now()
                db.session.commit()
            from base_donnees import Notification
            db.session.add(Notification(
                user_id=m.get("proprietaire_id", ""),
                titre="Analyse terminée" if m["etat"] == "terminé" else "Analyse échouée",
                message=m["nom"], type="analyse" if m["etat"] == "terminé" else "erreur",
                lien=f"/seances/{sid}"))
            db.session.commit()
        except Exception:
            db.session.rollback()


@app.get("/api/sessions")
@scope_organisation
def liste():
    with LOCK:
        metas = [copy.deepcopy(m) for m in SESSIONS.values() if session_visible(m)]
    return jsonify(sorted((resume(m) for m in metas), key=lambda s: s["date"], reverse=True))


@app.get("/api/sessions/<sid>")
@scope_organisation
def lire(sid):
    m = instantane(sid)
    if m is None or not session_visible(m):
        return erreur_standard(404)
    return jsonify(detail(m))


@app.get("/api/sessions/<sid>/flux")
@scope_organisation
def flux(sid):
    """Progression en Server-Sent Events : plus de polling toutes les 1,5 s."""
    meta = instantane(sid)
    if meta is None or not session_visible(meta):
        return erreur_standard(404)

    def evenements():
        dernier = None
        while True:
            with LOCK:
                m = SESSIONS.get(sid)
                etat = avancement(m) if m is not None else None
            if etat != dernier:                   # n'envoyer que ce qui change
                yield "data: " + json.dumps(etat, ensure_ascii=False) + "\n\n"
                dernier = etat
            if etat is None or etat.get("etat") != "en cours":
                return
            time.sleep(0.6)

    return Response(stream_with_context(evenements()), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/sessions/<sid>/<vid>/bilan.pdf")
@scope_organisation
def bilan(sid, vid):
    """Bilan PDF mesuré, comparé aux références Top 100 ATP."""
    m = instantane(sid)
    if m is None or not session_visible(m):
        return erreur_standard(404)
    v = next((w for w in m["videos"] if w["id"] == vid), None)
    if v is None or v["etat"] != "terminé":
        return erreur("ANALYSE_NON_TERMINEE", "Cette analyse n'est pas terminée.", 404)
    from rapport import construire
    d = os.path.join(DATA, sid, vid)
    try:
        with open(os.path.join(d, "resultat.json"), encoding="utf-8") as fh:
            res = json_propre(json.load(fh))
        construire(res, m, v, d, os.path.join(d, "bilan.pdf"))
    except Exception as e:
        log.exception("bilan impossible : %s/%s", sid, vid)
        return erreur("BILAN_IMPOSSIBLE", f"Bilan impossible : {e}", 500)
    propre = "".join(c if (c.isalnum() or c in " -_") else "_" for c in f"Bilan {m['nom']} {v['label']}")
    return send_from_directory(d, "bilan.pdf", as_attachment=True,
                               download_name=propre.strip().replace(" ", "_")+".pdf")


@app.delete("/api/sessions/<sid>/<vid>")
@scope_organisation
def retirer_entree(sid, vid):
    """Retire un service (ou une vue) d'une séance : le repérage se trompe parfois, et
    aucun critère de mesure ne distingue un geste à vide d'un vrai service."""
    with LOCK:
        m = SESSIONS.get(sid)
        if m is None or not session_visible(m):
            return erreur_standard(404)
        if m["etat"] == "en cours":
            return erreur("ANALYSE_EN_COURS", "Analyse en cours, suppression impossible.", 409)
        v = next((w for w in m["videos"] if w["id"] == vid), None)
        if v is None:
            return erreur_standard(404)
        if len(m["videos"]) <= 1:
            return erreur("DERNIERE_ENTREE",
                          "C'est la seule entrée de la séance : supprime la séance entière.", 409)
        m["videos"].remove(v)
        if m.get("mode") == "services":                 # on renumérote pour ne pas laisser de trou
            for n, w in enumerate(m["videos"], start=1):
                if w["label"].startswith("Service "):
                    w["label"] = f"Service {n}"
        m["etat"] = etat_seance(m)                      # ne jamais laisser « terminé » sans résultat
        sauver(sid)
        restants = len(m["videos"])
    d = os.path.join(DATA, sid, vid)
    for _ in range(3):
        shutil.rmtree(d, ignore_errors=True)
        if not os.path.exists(d):
            break
        time.sleep(0.4)
    audit("suppression_vue", "analyse", sid)
    return jsonify(ok=True, etat=m["etat"], restants=restants, fichiers_restants=os.path.exists(d))


@app.delete("/api/sessions/<sid>")
@scope_organisation
def supprimer(sid):
    with LOCK:
        m = SESSIONS.get(sid)
        if m is None or not session_visible(m):
            return erreur_standard(404)
        if m["etat"] == "en cours":
            return erreur("ANALYSE_EN_COURS", "Analyse en cours, suppression impossible.", 409)
        SESSIONS.pop(sid)
    d = os.path.join(DATA, sid)
    for _ in range(3):           # sous Windows, une vidéo encore ouverte par un lecteur
        shutil.rmtree(d, ignore_errors=True)   # bloque la suppression de son fichier
        if not os.path.exists(d):
            break
        time.sleep(0.4)
    restants = [os.path.join(r, f) for r, _, fs in os.walk(d) for f in fs] if os.path.exists(d) else []
    if restants:
        log.warning("séance %s retirée mais %s fichier(s) encore sur le disque (fermez le lecteur "
                    "vidéo) : %s", sid, len(restants), restants[0])
    try:
        a = Analysis.query.get(sid)
        if a is not None:
            db.session.delete(a)
            db.session.commit()
    except Exception:
        db.session.rollback()
    audit("suppression_analyse", "analyse", sid)
    return jsonify(ok=True, fichiers_restants=len(restants))


@app.get("/files/<sid>/<vid>/<nom>")
@scope_organisation
def fichier(sid, vid, nom):
    with LOCK:
        m = SESSIONS.get(sid)
    if m is None or not session_visible(m) or not vid.startswith("v") or not vid[1:].isdigit():
        return erreur_standard(404)
    if request.args.get("dl") == "1":      # téléchargement : nom de fichier lisible (séance + vue)
        lab = next((v["label"] for v in m["videos"] if v["id"] == vid), vid)
        propre = "".join(c if (c.isalnum() or c in " -_") else "_" for c in f"{m['nom']} {lab}").strip().replace(" ", "_")
        return send_from_directory(os.path.join(DATA, sid, vid), nom, as_attachment=True,
                                   download_name=f"{propre}_{nom}")
    return send_from_directory(os.path.join(DATA, sid, vid), nom, conditional=True)   # conditional : déplacement dans la vidéo


@app.errorhandler(RequestEntityTooLarge)
def trop_volumineux(_e):
    return erreur("FICHIER_TROP_GROS",
                  f"Vidéo trop volumineuse : {MAX_OCTETS/1024**3:.1f} Go maximum. "
                  "Coupe-la ou réduit sa résolution avant de l'envoyer.", 413)


@app.errorhandler(HTTPException)
def erreur_http(e):
    """Convertit toutes les erreurs Flask au format {ok, code, message, erreur}."""
    if e.code == 413:
        return trop_volumineux(e)
    return erreur_standard(e.code or 500, e.description)


@app.errorhandler(Exception)
def erreur_inattendue(e):
    """Aucune trace Python ne doit fuir vers le navigateur."""
    log.exception("erreur non gérée : %s", e)
    return erreur_standard(500)


charger()

# Helper: vérification d'appartenance organisationnelle
def user_organisation(user, org_id):
    """Vérifie si l'utilisateur appartient à l'organisation."""
    if user.role == "super_admin":
        return True
    mem = Membership.query.filter_by(user_id=user.id, organisation_id=org_id, actif=True).first()
    return mem is not None

def user_role_organisation(user, org_id):
    """Retourne le rôle de l'utilisateur dans l'organisation."""
    if user.role == "super_admin":
        return "super_admin"
    mem = Membership.query.filter_by(user_id=user.id, organisation_id=org_id, actif=True).first()
    return mem.role if mem else None

def organisation_existe(org_id):
    """Vérifie qu'une organisation existe."""
    return Organization.query.get(org_id) is not None

# Routes organisations
@app.get("/api/organisations")
@scope_organisation
def lister_organisations():
    """Lister toutes les organisations (super_admin voit toutes, autres voient les leurs)."""
    if current_user.role == "super_admin":
        orgs = Organization.query.all()
    else:
        orgs = Organization.query.filter(
            Organization.id.in_(
                db.session.query(Membership.organisation_id)
                .filter(Membership.user_id == current_user.id)
                .filter(Membership.actif == True)
            )
        ).all()
    return jsonify(ok=True, organisations=[dict(id=o.id, nom=o.nom, description=o.description) for o in orgs])

@app.post("/api/organisations")
@scope_organisation
@exige_roles("super_admin")
def creer_organisation():
    """Créer une nouvelle organisation (super_admin seulement)."""
    data = request.get_json(force=True, silent=True) or {}
    org = Organization(id=data.get("id", "org-" + str(hash(data.get("nom", "org")))), nom=data["nom"], description=data.get("description"))
    db.session.add(org)
    db.session.commit()
    return jsonify(ok=True, organisation=dict(id=org.id, nom=org.nom, description=org.description))

# Routes memberships
@app.get("/api/memberships")
@scope_organisation
def lister_memberships():
    """Lister les memberships d'un utilisateur ou d'une organisation."""
    org_id = request.args.get("organisation_id")
    if org_id:
        # Memberships d'une organisation
        if not user_organisation(current_user, org_id) and current_user.role != "super_admin":
            return erreur_standard(403)
        memss = Membership.query.filter_by(organisation_id=org_id).all()
    else:
        # Memberships de l'utilisateur connecté
        memss = Membership.query.filter_by(user_id=current_user.id).all()
    return jsonify(ok=True, memberships=[dict(id=m.id, user_id=m.user_id, organisation_id=m.organisation_id, role=m.role, actif=m.actif) for m in memss])

@app.post("/api/memberships")
@scope_organisation
@exige_roles("club_admin")
def creer_membership():
    """Créer un membership (super_admin ou club_admin)."""
    data = request.get_json(force=True, silent=True) or {}
    if not dans_organisation(data.get("organisation_id")):
        return erreur_standard(403)
    # Vérifier que l'organisation existe
    if not organisation_existe(data["organisation_id"]):
        return jsonify(erreur="Organisation inexistante"), 400
    # Vérifier que l'utilisateur n'appartient pas déjà
    if Membership.query.filter_by(user_id=data["user_id"], organisation_id=data["organisation_id"]).first():
        return jsonify(erreur="Membership déjà existant"), 400
    mem = Membership(user_id=data["user_id"], organisation_id=data["organisation_id"], role=data.get("role", "athlete"))
    db.session.add(mem)
    db.session.commit()
    return jsonify(ok=True, membership=dict(id=mem.id, user_id=mem.user_id, organisation_id=mem.organisation_id, role=mem.role, actif=mem.actif))

# ... (rest of the routes) ...

if __name__ == "__main__":
    app.run(host=os.environ.get("SPOVIO_HOTE", "127.0.0.1"),
            port=int(os.environ.get("SPOVIO_PORT", "5000")),
            debug=os.environ.get("SPOVIO_DEBUG", "0") == "1", use_reloader=False)