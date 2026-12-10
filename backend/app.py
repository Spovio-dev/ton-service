"""Serveur Flask : séances d'analyse (plusieurs vues ou plusieurs services), historique daté sur disque."""
import os, re, json, time, uuid, shutil, tempfile, threading, traceback, secrets
from datetime import datetime
from functools import wraps
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__); CORS(app)
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
os.makedirs(DATA, exist_ok=True)
SESSIONS = {}          # sid -> meta (dict), sauvegardé dans data/<sid>/meta.json
LOCK = threading.Lock()
AUTH_FILE = os.path.join(DATA, "auth.json")
ROLES = ("admin", "coach", "player")
# Statuts de travail du coach : les scores /100 viennent de l'IA, le coach n'ajoute que des remarques.
WORKFLOW_STATUTS = ("brouillon", "terminee", "validee", "a_revoir")
STATUT_CANONIQUE = {
    "brouillon": "en_analyse",
    "a_revoir": "en_analyse",
    "terminee": "terminee",
    "validee": "terminee",
}
COACH_ID = "u-coach"
COACH_EMAIL = "coach@spovio.net"
AUTH = {"users": {}, "emails": {}, "tokens": {}, "notifications": [], "activity": [],
        "roster": [], "coach_seed_v1": False}
AUTH_LOCK = threading.RLock()


# ------------------------------------------------------------------ comptes / auth
# Persistance volontairement simple (JSON local) : ce backend reste un outil
# d'entraînement mono-serveur. Les mots de passe sont hashés, jamais stockés en clair.

def now_iso():
    return datetime.now().isoformat(timespec="seconds")


def sauver_auth():
    with AUTH_LOCK:
        tmp = AUTH_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(AUTH, fh, ensure_ascii=False, indent=1)
        os.replace(tmp, AUTH_FILE)


def charger_auth():
    """Charge les comptes, ou crée les comptes de démonstration au premier lancement."""
    global AUTH
    with AUTH_LOCK:
        if os.path.exists(AUTH_FILE):
            try:
                AUTH = json.load(open(AUTH_FILE, encoding="utf-8"))
            except Exception:
                traceback.print_exc()
                AUTH = {}
        for key, default in (("users", {}), ("emails", {}), ("tokens", {}),
                             ("notifications", []), ("activity", []),
                             ("roster", []), ("coach_seed_v1", False)):
            AUTH.setdefault(key, default)
        if not AUTH["users"]:
            _seed_comptes()
        AUTH["emails"] = {u["email"].lower(): uid for uid, u in AUTH["users"].items()}
        _migrer_coach()
        sauver_auth()


def _seed_comptes():
    """Comptes de démonstration ; les mots de passe peuvent être surchargés par l'environnement."""
    admin_pw = os.environ.get("SPOVIO_ADMIN_PASSWORD", "admin2026")
    player_pw = os.environ.get("SPOVIO_PLAYER_PASSWORD", "joueur2026")
    coach_pw = os.environ.get("SPOVIO_COACH_PASSWORD", "coach2026")
    comptes = [
        ("u-admin", "Wael Nouira", "wael.nouira@spovio.net", admin_pw, "admin", 181, "droite", "pro", "Spovio", True),
        (COACH_ID, "Claire Ben Amor", COACH_EMAIL, coach_pw, "coach", 170, "droite", "pro", "TC La Marsa", True),
        ("u-mahmoud", "Mahmoud Ben Ali", "mahmoud@spovio.net", player_pw, "player", 178, "droite", "competition", "TC La Marsa", True),
        ("u-sarra", "Sarra Trabelsi", "sarra@spovio.net", player_pw, "player", 172, "gauche", "competition", "TC La Marsa", True),
        ("u-yassine", "Yassine Gharbi", "yassine@spovio.net", player_pw, "player", 185, "droite", "loisir", "TC La Marsa", True),
        ("u-lina", "Lina Haddad", "lina@spovio.net", player_pw, "player", 165, "droite", "debutant", "TC La Marsa", True),
        ("u-karim", "Karim Jaziri", "karim@spovio.net", player_pw, "player", 190, "droite", "pro", "Club Ennasr", True),
        ("u-ines", "Inès Mansour", "ines@spovio.net", player_pw, "player", 170, "droite", "loisir", "TC La Marsa", False),
    ]
    for uid_, nom, email, pw, role, taille, main, niveau, club, actif in comptes:
        AUTH["users"][uid_] = dict(id=uid_, full_name=nom, email=email.lower(),
                                   password_hash=generate_password_hash(pw), role=role,
                                   height_cm=taille, hand=main, level=niveau, club=club,
                                   active=actif, created_at=now_iso(), last_login_at=None)


# ------------------------------------------------------------------ effectif / coach
# Une « fiche » de l'effectif n'est pas un compte : elle porte l'email, le club et
# le coach référent.Attribuer le rôle Coach depuis l'admin crée/met à jour la fiche.

def fiche_par_email(email):
    email = (email or "").strip().lower()
    with AUTH_LOCK:
        return next((p for p in AUTH.get("roster", []) if p["email"].lower() == email), None)


def fiche_par_id(pid):
    with AUTH_LOCK:
        return next((p for p in AUTH.get("roster", []) if p["id"] == pid), None)


def sync_effectif_compte(u):
    """Crée ou rafraîchit la fiche d'effectif liée à un compte (appelée aux changements de rôle)."""
    fiche = fiche_par_email(u["email"])
    with AUTH_LOCK:
        if not fiche:
            fiche = dict(id="p-" + uuid.uuid4().hex[:10], fullName=u["full_name"],
                         email=u["email"].lower(), userId=None, coachId=None,
                         heightCm=u.get("height_cm"), hand=u.get("hand", "droite"),
                         level=u.get("level", "loisir"), club=u.get("club"),
                         notes=None, upcoming=[], createdAt=now_iso(), updatedAt=now_iso())
            AUTH["roster"].append(fiche)
        else:
            fiche.update(fullName=u["full_name"], email=u["email"].lower(),
                         heightCm=u.get("height_cm"), hand=u.get("hand", "droite"),
                         level=u.get("level", "loisir"), club=u.get("club"),
                         updatedAt=now_iso())
        # Un coach n'est pas son propre joueur ; un joueur redevient un joueur.
        fiche["userId"] = u["id"] if u["role"] == "player" else None
        if u["role"] == "coach":
            fiche["coachId"] = None
        sauver_auth()
    return fiche


def _migrer_coach():
    """Ajoute le compte coach et les fiches d'effectif aux installations déjà existantes."""
    with AUTH_LOCK:
        if COACH_EMAIL not in AUTH["emails"]:
            uid_ = COACH_ID if COACH_ID not in AUTH["users"] else uuid.uuid4().hex
            AUTH["users"][uid_] = dict(id=uid_, full_name="Claire Ben Amor", email=COACH_EMAIL,
                                       password_hash=generate_password_hash(
                                           os.environ.get("SPOVIO_COACH_PASSWORD", "coach2026")),
                                       role="coach", height_cm=170, hand="droite", level="pro",
                                       club="TC La Marsa", active=True, created_at=now_iso(),
                                       last_login_at=None)
            AUTH["emails"][COACH_EMAIL] = uid_
        nouveaux = [dict(u) for uid_, u in AUTH["users"].items()
                    if not any(p["email"].lower() == u["email"].lower() for p in AUTH["roster"])]
    for u in nouveaux:
        sync_effectif_compte(u)
    with AUTH_LOCK:
        if not AUTH.get("coach_seed_v1"):
            for email in ("mahmoud@spovio.net", "sarra@spovio.net", "lina@spovio.net"):
                fiche = fiche_par_email(email)
                if fiche and not fiche.get("coachId"):
                    fiche["coachId"] = COACH_ID
                    fiche["updatedAt"] = now_iso()
            AUTH["coach_seed_v1"] = True
            sauver_auth()


def joueurs_du_coach(coach_id):
    """Retourne (ids des fiches, ids des comptes) dont le coach référent est `coach_id`."""
    with AUTH_LOCK:
        fiches = [p for p in AUTH.get("roster", []) if p.get("coachId") == coach_id]
    return ({p["id"] for p in fiches}, {p["userId"] for p in fiches if p.get("userId")})


def public_user(u):
    if not u:
        return None
    return dict(id=u["id"], fullName=u["full_name"], email=u["email"], role=u["role"],
                heightCm=u.get("height_cm"), hand=u.get("hand", "droite"),
                level=u.get("level", "loisir"), club=u.get("club"),
                active=u.get("active", True), createdAt=u.get("created_at"),
                lastLoginAt=u.get("last_login_at"))


def find_email(email):
    with AUTH_LOCK:
        return AUTH["users"].get(AUTH["emails"].get((email or "").strip().lower()))


def token_depuis_requete():
    """Bearer, en-tête historique ou `?token=` pour les balises <video>/<img> privées."""
    header = request.headers.get("Authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return (request.headers.get("X-Session-Token", "") or request.args.get("token", "")).strip()


def current_user():
    token = token_depuis_requete()
    if not token:
        return None
    with AUTH_LOCK:
        uid_ = AUTH["tokens"].get(token)
        u = AUTH["users"].get(uid_) if uid_ else None
        return dict(u) if u and u.get("active", True) else None


def require_auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        u = current_user()
        if not u:
            return jsonify(erreur="Connecte-toi pour continuer."), 401
        return fn(u, *args, **kwargs)
    return wrapper


def require_admin(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        u = current_user()
        if not u:
            return jsonify(erreur="Connecte-toi pour continuer."), 401
        if u.get("role") != "admin":
            return jsonify(erreur="Action réservée à l'admin."), 403
        return fn(u, *args, **kwargs)
    return wrapper


def require_coach(fn):
    """Coach ou admin : l'admin peut ouvrir un espace coach pour vérifier les droits."""
    @wraps(fn)
    def wrapper(*args, **kwargs):
        u = current_user()
        if not u:
            return jsonify(erreur="Connecte-toi pour continuer."), 401
        if u.get("role") not in ("coach", "admin"):
            return jsonify(erreur="Espace réservé aux coachs."), 403
        return fn(u, *args, **kwargs)
    return wrapper


def log_activity(user_id, action, actor_id=None, detail=None):
    with AUTH_LOCK:
        u = AUTH["users"].get(user_id)
        AUTH["activity"].insert(0, dict(id=uuid.uuid4().hex, userId=user_id,
                                        userName=u["full_name"] if u else "Compte supprimé",
                                        actorId=actor_id, action=action, detail=detail,
                                        createdAt=now_iso()))
        AUTH["activity"] = AUTH["activity"][:500]
        sauver_auth()


def notify_user(user_id, kind, title, body, analysis_id=None):
    if not user_id:
        return
    with AUTH_LOCK:
        AUTH["notifications"].insert(0, dict(id=uuid.uuid4().hex, userId=user_id, kind=kind,
                                             title=title, body=body, analysisId=analysis_id,
                                             read=False, createdAt=now_iso()))
        AUTH["notifications"] = AUTH["notifications"][:500]
        sauver_auth()


def erreur_validation(data):
    """Retourne (message, statut) ou None."""
    nom = (data.get("fullName") or data.get("full_name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    pw = data.get("password") or ""
    taille = data.get("heightCm", data.get("height_cm"))
    if len(nom) < 2:
        return "Indique ton nom et prénom.", 400
    if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
        return "Adresse e-mail invalide.", 400
    if len(pw) < 6:
        return "Le mot de passe doit faire au moins 6 caractères.", 400
    if taille not in (None, ""):
        try:
            t = float(taille)
            if not 120 <= t <= 230:
                return "La taille doit être comprise entre 120 et 230 cm.", 400
        except (TypeError, ValueError):
            return "La taille doit être un nombre.", 400
    if find_email(email):
        return "Un compte existe déjà avec cet e-mail.", 409
    return None


def creer_compte(data, actor_id=None, force_role=None):
    err = erreur_validation(data)
    if err:
        return None, err
    uid_ = uuid.uuid4().hex
    # L'inscription publique crée toujours un Membre : le rôle Coach ne peut venir que de l'admin.
    role = force_role if force_role else (data.get("role") if actor_id else "player")
    if role not in ROLES:
        role = "player"
    with AUTH_LOCK:
        AUTH["users"][uid_] = dict(
            id=uid_, full_name=(data.get("fullName") or data.get("full_name")).strip(),
            email=(data.get("email") or "").strip().lower(),
            password_hash=generate_password_hash(data["password"]),
            role=role,
            height_cm=float(data["heightCm"]) if data.get("heightCm", data.get("height_cm")) not in (None, "") else None,
            hand=data.get("hand", "droite"), level=data.get("level", "loisir"),
            club=(data.get("club") or "").strip() or None, active=True,
            created_at=now_iso(), last_login_at=now_iso() if not actor_id else None)
        AUTH["emails"][AUTH["users"][uid_]["email"]] = uid_
        sauver_auth()
    sync_effectif_compte(AUTH["users"][uid_])
    log_activity(uid_, "compte_cree", actor_id, None)
    notify_user(uid_, "compte", "Bienvenue sur Spovio",
                "Envoie ta première vidéo de service pour obtenir ton analyse en 8 étapes.")
    return AUTH["users"][uid_], None


def supprimer_sessions_utilisateur(user_id):
    """Supprime les séances et la fiche d'effectif d'un compte avant sa suppression."""
    for sid in [s for s, m in SESSIONS.items() if m.get("user_id") == user_id]:
        SESSIONS.pop(sid, None)
        shutil.rmtree(os.path.join(DATA, sid), ignore_errors=True)
    with AUTH_LOCK:
        AUTH["roster"] = [p for p in AUTH.get("roster", []) if p.get("userId") != user_id]
        for p in AUTH.get("roster", []):
            if p.get("coachId") == user_id:
                p["coachId"] = None
        sauver_auth()


def sauver(sid):
    with LOCK:
        json.dump(SESSIONS[sid], open(os.path.join(DATA, sid, "meta.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def charger():
    for sid in os.listdir(DATA):
        p = os.path.join(DATA, sid, "meta.json")
        if os.path.exists(p):
            try:
                m = json.load(open(p, encoding="utf-8"))
                if m.get("etat") == "en cours":      # serveur arrêté pendant l'analyse
                    m["etat"] = "interrompu"
                    for v in m["videos"]:
                        if v["etat"] in ("en cours", "en attente"): v["etat"] = "interrompu"
                if not m.get("user_id"):             # séances créées avant l'auth
                    m["user_id"] = "u-admin"
                SESSIONS[sid] = m
            except Exception: traceback.print_exc()


def taille_dossier(d):
    return sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(d) for f in fs
               if os.path.exists(os.path.join(r, f)))


def fiabilite_resultat(res):
    """Part des tuiles mesurées fiables, sur 100. Aucune valeur si rien n'est mesuré."""
    tuiles = [t for e in (res or {}).get("etapes", []) for t in e.get("tuiles", [])]
    if not tuiles:
        return None
    return round(100 * sum(1 for t in tuiles if t.get("fiable")) / len(tuiles))


def fiabilite_session(m):
    vals = []
    for v in m["videos"]:
        if v["etat"] != "terminé":
            continue
        try:
            r = json.load(open(os.path.join(DATA, m["id"], v["id"], "resultat.json"), encoding="utf-8"))
        except Exception:
            continue
        f = fiabilite_resultat(r)
        if f is not None:
            vals.append(f)
    return round(sum(vals) / len(vals)) if vals else None


def nom_player(m):
    fiche = fiche_par_id(m.get("player_id")) if m.get("player_id") else None
    if fiche:
        return fiche["fullName"]
    u = AUTH["users"].get(m.get("user_id"))
    return u["full_name"] if u else None


def resume(m):
    thumb = None
    for v in m["videos"]:
        if v["etat"] == "terminé": thumb = f"/files/{m['id']}/{v['id']}/etape_6.jpg"; break
    d = os.path.join(DATA, m["id"])
    return dict(id=m["id"], nom=m["nom"], date=m["date"], taille_cm=m.get("taille_cm"), etat=m["etat"], thumb=thumb,
                mode=m.get("mode", "vues"), user_id=m.get("user_id"), poids=taille_dossier(d),
                resultat_manuel=m.get("resultat_manuel"), coach_id=m.get("coach_id"),
                player_id=m.get("player_id"), player_name=nom_player(m), prive=bool(m.get("prive")),
                fiabilite=fiabilite_session(m),
                vues=[dict(id=v["id"], label=v["label"], etat=v["etat"]) for v in m["videos"]])


def detail(m):
    out = dict(m); out["videos"] = []
    # Même forme que resume(): le frontend peut compter les vues sans distinguer
    # l'endpoint détail de l'endpoint liste.
    out["vues"] = [dict(id=v["id"], label=v["label"], etat=v["etat"]) for v in m["videos"]]
    out["poids"] = taille_dossier(os.path.join(DATA, m["id"]))
    out["resultat_manuel"] = m.get("resultat_manuel")
    for v in m["videos"]:
        v = dict(v)
        if v["etat"] == "terminé":
            try: v["resultat"] = json.load(open(os.path.join(DATA, m["id"], v["id"], "resultat.json"), encoding="utf-8"))
            except Exception: v["etat"] = "erreur"; v["erreur"] = "résultat introuvable"
        out["videos"].append(v)
    return out


@app.get("/api/ping")
def ping():
    return jsonify(ok=True, auth=True, version=2)


# ---------------------------------------------------------------- auth
@app.post("/api/auth/signup")
def signup():
    data = request.get_json(silent=True) or {}
    u, err = creer_compte(data)
    if err:
        return jsonify(erreur=err[0]), err[1]
    token = secrets.token_urlsafe(32)
    with AUTH_LOCK:
        AUTH["tokens"][token] = u["id"]
        u["last_login_at"] = now_iso()
        sauver_auth()
    log_activity(u["id"], "connexion", u["id"])
    return jsonify(token=token, user=public_user(u)), 201


@app.post("/api/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    u = find_email(data.get("email"))
    if not u or not check_password_hash(u["password_hash"], data.get("password") or ""):
        return jsonify(erreur="E-mail ou mot de passe incorrect."), 401
    if not u.get("active", True):
        return jsonify(erreur="Ce compte est suspendu. Contacte ton entraîneur."), 403
    token = secrets.token_urlsafe(32)
    with AUTH_LOCK:
        AUTH["tokens"][token] = u["id"]
        u["last_login_at"] = now_iso()
        sauver_auth()
    log_activity(u["id"], "connexion", u["id"])
    return jsonify(token=token, user=public_user(u))


@app.get("/api/auth/me")
@require_auth
def auth_me(user):
    return jsonify(user=public_user(user))


@app.post("/api/auth/logout")
@require_auth
def auth_logout(user):
    header = request.headers.get("Authorization", "")
    token = header[7:].strip() if header.lower().startswith("bearer ") else request.headers.get("X-Session-Token", "")
    with AUTH_LOCK:
        AUTH["tokens"].pop(token, None)
        sauver_auth()
    log_activity(user["id"], "deconnexion", user["id"])
    return jsonify(ok=True)


@app.patch("/api/auth/me")
@require_auth
def auth_update_me(user):
    data = request.get_json(silent=True) or {}
    patch = {}
    if "fullName" in data:
        if len(str(data["fullName"]).strip()) < 2:
            return jsonify(erreur="Nom trop court."), 400
        patch["full_name"] = str(data["fullName"]).strip()
    if "heightCm" in data:
        h = data["heightCm"]
        if h not in (None, ""):
            try:
                if not 120 <= float(h) <= 230:
                    return jsonify(erreur="La taille doit être comprise entre 120 et 230 cm."), 400
                patch["height_cm"] = float(h)
            except (TypeError, ValueError):
                return jsonify(erreur="Taille invalide."), 400
        else:
            patch["height_cm"] = None
    for src, dst in (("hand", "hand"), ("level", "level"), ("club", "club")):
        if src in data:
            patch[dst] = data[src]
    with AUTH_LOCK:
        AUTH["users"][user["id"]].update(patch)
        sauver_auth()
        updated = AUTH["users"][user["id"]]
    log_activity(user["id"], "profil_modifie", user["id"])
    return jsonify(user=public_user(updated))


@app.post("/api/auth/password")
@require_auth
def auth_change_password(user):
    data = request.get_json(silent=True) or {}
    if not check_password_hash(user["password_hash"], data.get("current") or ""):
        return jsonify(erreur="Mot de passe actuel incorrect."), 400
    if len(data.get("next") or "") < 6:
        return jsonify(erreur="Le nouveau mot de passe doit faire au moins 6 caractères."), 400
    with AUTH_LOCK:
        AUTH["users"][user["id"]]["password_hash"] = generate_password_hash(data["next"])
        sauver_auth()
    return jsonify(ok=True)


def _creer(user_id=None, coach_id=None, player_id=None, prive=False):
    fichiers = request.files.getlist("videos")
    if not fichiers or not any(f.filename for f in fichiers): return jsonify(erreur="Aucune vidéo reçue"), 400
    labels, crops = request.form.getlist("labels"), request.form.getlist("crops")
    debuts, fins = request.form.getlist("debuts"), request.form.getlist("fins")

    def borne(liste, i):
        """Seconde choisie par l'utilisateur, ou None si la case est vide."""
        if i >= len(liste) or liste[i].strip() == "": return None
        try: v = float(liste[i])
        except ValueError: return None
        return max(0.0, round(v, 3))
    sid = uuid.uuid4().hex[:8]; os.makedirs(os.path.join(DATA, sid))
    garder = request.form.get("garder_temps", "1") == "1"
    try: taille = float(request.form.get("taille_cm", ""))
    except ValueError: taille = None
    if taille is not None and not 120 <= taille <= 230: return jsonify(erreur="Taille du joueur : entre 120 et 230 cm"), 400
    # une seule vidéo + plusieurs coupes = plusieurs services du même enregistrement,
    # envoyés une seule fois ; mode=comparaison = un joueur par fichier, à mettre en regard ;
    # sinon une entrée par fichier (plusieurs caméras du même service).
    if len(fichiers) == 1 and len(debuts) > 1: mode = "services"
    elif (request.form.get("mode") or "") == "comparaison": mode = "comparaison"
    else: mode = "vues"
    entrees = max(len(fichiers), len(debuts)) if mode == "services" else len(fichiers)
    now = datetime.now()
    m = dict(id=sid, nom=(request.form.get("nom") or "").strip() or "Service sans nom", date=now.isoformat(timespec="seconds"),
             etat="en cours", garder_temps=garder, taille_cm=taille, mode=mode, user_id=user_id,
             coach_id=coach_id, player_id=player_id, prive=prive, videos=[])
    for i in range(entrees):
        f = fichiers[0] if mode == "services" else fichiers[i]
        vid = f"v{i+1}"; d = os.path.join(DATA, sid, vid); os.makedirs(d)
        ext = os.path.splitext(f.filename)[1].lower() or ".mp4"
        chemin = os.path.join(d, "brute" + ext)
        if mode == "services" and i > 0:
            shutil.copy(os.path.join(DATA, sid, "v1", "brute" + ext), chemin)   # même source
        else:
            f.save(chemin)
        lab = (labels[i] if i < len(labels) else "auto") or "auto"
        d0, d1 = borne(debuts, i), borne(fins, i)
        if d0 is not None and d1 is not None and d1 - d0 < 0.5:
            shutil.rmtree(os.path.join(DATA, sid), ignore_errors=True)
            return jsonify(erreur=f"{f.filename} : garde au moins une demi-seconde entre le début et la fin"), 400
        if mode == "services":
            label, auto = f"Service {i+1}", False
        elif mode == "comparaison":
            # « Lina Chedli_Deuce T_vue1-gauche.mp4 » -> « Lina Chedli_Deuce T »
            base = os.path.splitext(os.path.basename(f.filename))[0]
            label, auto = (re.split(r"_vue\s*\d*", base, flags=re.I)[0].strip() or base), False
        else:
            label, auto = ("Vue (auto)" if lab == "auto" else lab), (lab == "auto")
        m["videos"].append(dict(id=vid, fichier=f.filename, brute="brute" + ext, label=label, label_auto=auto,
                                crop=(crops[i] if i < len(crops) else "auto") or "auto", debut=d0, fin=d1,
                                etat="en attente", etape="En attente", progression=0.0, erreur=None))
    SESSIONS[sid] = m; sauver(sid)
    log_activity(user_id, "analyse_envoyee", user_id, m["nom"])
    # Le coach est notifié dès qu'un de ses joueurs envoie une vidéo.
    coach = AUTH["users"].get(coach_id) if coach_id else None
    if not coach and user_id:
        fiche = next((p for p in AUTH.get("roster", []) if p.get("userId") == user_id), None)
        coach = AUTH["users"].get(fiche.get("coachId")) if fiche and fiche.get("coachId") else None
    if coach:
        notify_user(coach["id"], "resultat", f"Analyse reçue : {m['nom']}",
                    "Un joueur de ton effectif a envoyé une nouvelle vidéo.", sid)
    threading.Thread(target=_travail, args=(sid,), daemon=True).start()
    return jsonify(id=sid, videos=[v["id"] for v in m["videos"]])


# --- endpoints publics historiques (l'ancien front continue de fonctionner) ---
@app.post("/api/sessions")
def creer():
    u = current_user()
    return _creer(u["id"] if u else None)


# --- endpoints authentifiés utilisés par le nouveau design ---
@app.post("/api/me/sessions")
@require_auth
def creer_moi(user):
    return _creer(user["id"])


@app.post("/api/services")
def reperer():
    """Repère les services d'une vidéo qui en contient plusieurs (balayage rapide, sans analyse)."""
    f = request.files.get("video")
    if not f or not f.filename: return jsonify(erreur="Aucune vidéo reçue"), 400
    from pipeline import reperer_services
    d = tempfile.mkdtemp(prefix="spovio_")      # hors de data/ : un dossier = une séance
    chemin = os.path.join(d, "a" + (os.path.splitext(f.filename)[1].lower() or ".mp4"))
    try:
        f.save(chemin)
        return jsonify(reperer_services(chemin))
    except Exception as e:
        traceback.print_exc(); return jsonify(erreur=f"Repérage impossible : {e}"), 500
    finally:
        shutil.rmtree(d, ignore_errors=True)


@app.post("/api/comparer")
def comparer():
    """Deux vidéos montrent-elles la même série, filmée de deux endroits ?"""
    fs = request.files.getlist("videos")
    if len(fs) != 2 or not all(f.filename for f in fs):
        return jsonify(erreur="Il faut exactement deux vidéos à comparer"), 400
    from pipeline import comparer_vues
    d = tempfile.mkdtemp(prefix="spovio_cmp_")
    try:
        chemins = []
        for i, f in enumerate(fs):
            p = os.path.join(d, f"v{i}" + (os.path.splitext(f.filename)[1].lower() or ".mp4"))
            f.save(p); chemins.append(p)
        r = comparer_vues(*chemins)
        r["fichier_a"], r["fichier_b"] = fs[0].filename, fs[1].filename
        return jsonify(r)
    except Exception as e:
        traceback.print_exc(); return jsonify(erreur=f"Comparaison impossible : {e}"), 500
    finally:
        shutil.rmtree(d, ignore_errors=True)


def _separer_vues(sid):
    """Une vidéo contenant 2 caméras côte à côte devient 2 vues analysées séparément (gauche / droite)."""
    from pipeline import est_double
    m = SESSIONS[sid]
    if m.get("mode") in ("services", "comparaison"): return   # ni caméras à séparer, ni à regrouper
    for v in list(m["videos"]):
        d = os.path.join(DATA, sid, v["id"])
        try: double = v["crop"] == "auto" and est_double(os.path.join(d, v["brute"]))
        except Exception: double = False
        if not double: continue
        nid = f"v{len(m['videos'])+1}"; nd = os.path.join(DATA, sid, nid); os.makedirs(nd)
        shutil.copy(os.path.join(d, v["brute"]), os.path.join(nd, v["brute"]))
        v.update(crop="gauche", label="Vue gauche")
        m["videos"].append(dict(v, id=nid, crop="droite", label="Vue droite", etat="en attente", etape="En attente", progression=0.0, erreur=None))
    sauver(sid)


def _decouper_services(sid):
    """Une vidéo qui contient plusieurs services devient une entrée par service.

    Fait côté serveur : l'analyse découpe toujours, que l'interface ait eu le temps de
    repérer les services ou non. Si une coupe a été demandée à la main, on n'y touche pas.
    """
    from pipeline import reperer_services
    m = SESSIONS[sid]
    if m.get("mode") == "services" or len(m["videos"]) != 1: return
    v = m["videos"][0]
    if v.get("debut") is not None or v.get("fin") is not None: return
    d = os.path.join(DATA, sid, v["id"])
    v.update(etat="en cours", etape="Repérage des services", progression=0.01)
    svc = reperer_services(os.path.join(d, v["brute"])).get("services", [])
    if not svc: return
    v.update(debut=svc[0]["debut"], fin=svc[0]["fin"])
    if len(svc) == 1: return                 # un seul service : on cadre dessus, c'est plus précis
    m["mode"] = "services"
    v.update(label="Service 1", label_auto=False)
    for n, s in enumerate(svc[1:], start=2):
        nid = f"v{len(m['videos'])+1}"; nd = os.path.join(DATA, sid, nid); os.makedirs(nd, exist_ok=True)
        shutil.copy(os.path.join(d, v["brute"]), os.path.join(nd, v["brute"]))
        m["videos"].append(dict(v, id=nid, label=f"Service {n}", debut=s["debut"], fin=s["fin"],
                                etat="en attente", etape="En attente", progression=0.0, erreur=None))
    print(f"  séance {sid} : {len(svc)} services repérés, une analyse pour chacun", flush=True)
    sauver(sid)


def _cadrer_sur_le_service(sid):
    """Chaque entrée sans coupe manuelle est recadrée sur SON service.

    Les 8 étapes se détectent sur un service, pas sur une vidéo où le joueur attend
    avant et après. Vaut pour deux caméras du même service comme pour deux joueurs
    comparés : chaque vidéo est repérée séparément.
    """
    from pipeline import reperer_services
    m = SESSIONS[sid]
    if len(m["videos"]) < 2: return            # une seule vidéo : déjà traitée plus haut
    for v in m["videos"]:
        if v.get("debut") is not None or v.get("fin") is not None: continue
        d = os.path.join(DATA, sid, v["id"])
        v.update(etat="en cours", etape="Repérage du service", progression=0.01)
        try:
            svc = reperer_services(os.path.join(d, v["brute"])).get("services", [])
        except Exception:
            traceback.print_exc(); continue
        if svc:
            v.update(debut=svc[0]["debut"], fin=svc[0]["fin"])
            print(f"  {sid}/{v['id']} ({v['label']}) : service repéré {svc[0]['debut']}-{svc[0]['fin']} s", flush=True)
    sauver(sid)


def _travail(sid):
    from pipeline import analyser            # import tardif : le serveur démarre vite
    m = SESSIONS[sid]
    try: _separer_vues(sid)
    except Exception: traceback.print_exc()
    try: _decouper_services(sid)
    except Exception: traceback.print_exc()
    try: _cadrer_sur_le_service(sid)
    except Exception: traceback.print_exc()
    for v in m["videos"]:
        d = os.path.join(DATA, sid, v["id"])
        def prog(etape, p, v=v): v.update(etape=etape, progression=round(p, 3))
        try:
            v["etat"] = "en cours"
            res = analyser(os.path.join(d, v["brute"]), d, prog, v["crop"], m["garder_temps"], m.get("taille_cm"),
                           v.get("debut"), v.get("fin"))
            if v.get("label_auto"):          # nom de la vue deviné d'après la posture du joueur
                nom = res["vue_auto"]; deja = [w["label"] for w in m["videos"] if w is not v]
                v["label"] = nom if nom not in deja else f"{nom} ({sum(1 for x in deja if x.startswith(nom)) + 1})"
            v.update(etat="terminé", etape="Terminé", progression=1.0)
        except Exception as e:
            traceback.print_exc(); v.update(etat="erreur", erreur=str(e))
        sauver(sid)
    m["etat"] = "terminé" if any(v["etat"] == "terminé" for v in m["videos"]) else "erreur"
    sauver(sid)
    if m.get("user_id"):
        if m["etat"] == "terminé":
            notify_user(m["user_id"], "resultat", f"Analyse terminée : {m['nom']}",
                        "Ouvre la séance pour voir les 8 étapes et le bilan PDF.", sid)
            fiche = fiche_par_id(m.get("player_id")) if m.get("player_id") else None
            if fiche and fiche.get("userId") and fiche["userId"] != m["user_id"]:
                notify_user(fiche["userId"], "resultat", f"Nouvelle analyse : {m['nom']}",
                            "Ton coach a importé une séance filmée pour toi.", sid)
            log_activity(m["user_id"], "analyse_terminee", None, m["nom"])
        else:
            notify_user(m["user_id"], "info", f"Vidéo inexploitable : {m['nom']}",
                        "Renvoie une vidéo plus nette, joueur entier dans le cadre.", sid)
            log_activity(m["user_id"], "analyse_erreur", None, m["nom"])


@app.get("/api/sessions")
def liste():
    # Les séances privées (importées par un coach) ne fuient pas dans l'API historique.
    return jsonify(sorted((resume(m) for m in SESSIONS.values() if not m.get("prive")),
                          key=lambda s: s["date"], reverse=True))


@app.get("/api/sessions/<sid>")
def lire(sid):
    if sid not in SESSIONS: return jsonify(erreur="séance inconnue"), 404
    if SESSIONS[sid].get("prive"): return jsonify(erreur="séance privée"), 404
    return jsonify(detail(SESSIONS[sid]))


def _ses_propres(m, user):
    if user["role"] == "admin":
        return True
    if user["role"] == "coach":
        # Séances créées par le coach, rattachées à un de ses joueurs ou envoyées
        # par le compte d'un de ses joueurs. Jamais celles d'un autre coach.
        if m.get("user_id") == user["id"] or m.get("coach_id") == user["id"]:
            return True
        pids, uids = joueurs_du_coach(user["id"])
        return m.get("player_id") in pids or m.get("user_id") in uids
    # Joueur : ses propres séances, anciennes séances sans propriétaire,
    # ou séances importées pour lui par son coach (player_id lié à sa fiche).
    if m.get("user_id") in (None, user["id"]):
        return True
    fiche = fiche_par_email(user.get("email"))
    return bool(fiche and m.get("player_id") == fiche.get("id"))


@app.get("/api/me/sessions")
@require_auth
def mes_seances(user):
    return jsonify(sorted((resume(m) for m in SESSIONS.values() if _ses_propres(m, user)),
                          key=lambda s: s["date"], reverse=True))


@app.get("/api/me/sessions/<sid>")
@require_auth
def ma_seance(user, sid):
    if sid not in SESSIONS: return jsonify(erreur="séance inconnue"), 404
    if not _ses_propres(SESSIONS[sid], user): return jsonify(erreur="séance non autorisée"), 403
    return jsonify(detail(SESSIONS[sid]))


@app.get("/api/team")
@require_auth
def equipe(user):
    with AUTH_LOCK:
        return jsonify([public_user(u) for u in AUTH["users"].values()])


# ------------------------------------------------------------------ espace coach

def sessions_du_fiche(p):
    uid = p.get("userId")
    return [m for m in SESSIONS.values()
            if m.get("player_id") == p["id"] or (uid and m.get("user_id") == uid)]


def fiche_publique(p, detail=False):
    seances = sessions_du_fiche(p)
    fiables = [f for f in (fiabilite_session(m) for m in seances) if f is not None]
    out = dict(p)
    out.update(analyses=sum(len(m["videos"]) for m in seances),
               lastAnalysisAt=max((m["date"] for m in seances), default=None),
               fiabilite=round(sum(fiables) / len(fiables)) if fiables else None,
               coachName=None)
    if p.get("coachId"):
        coach = AUTH["users"].get(p["coachId"])
        out["coachName"] = coach["full_name"] if coach else None
    if detail:
        out["sessions"] = [resume(m) for m in sorted(seances, key=lambda x: x["date"], reverse=True)]
    return out


def fiche_autorisee(user, pid):
    p = fiche_par_id(pid)
    if not p:
        return None, (jsonify(erreur="Joueur introuvable."), 404)
    if user["role"] != "admin" and p.get("coachId") != user["id"]:
        return None, (jsonify(erreur="Ce joueur n'est pas dans ton effectif."), 403)
    return p, None


@app.get("/api/team/roster")
@require_auth
def effectif_complet(user):
    """L'effectif complet est visible par les Membres ; l'espace coach reste filtré."""
    with AUTH_LOCK:
        fiches = [dict(p) for p in AUTH.get("roster", [])]
    return jsonify([fiche_publique(p) for p in fiches])


@app.get("/api/coach/overview")
@require_coach
def coach_overview(user):
    pids, _ = joueurs_du_coach(user["id"]) if user["role"] != "admin" else (None, None)
    with AUTH_LOCK:
        fiches = [dict(p) for p in AUTH.get("roster", [])]
    if pids is not None:
        fiches = [p for p in fiches if p["id"] in pids]
    publics = [fiche_publique(p, True) for p in fiches]
    seances = [m for p in publics for m in p["sessions"]]
    fiables = [p["fiabilite"] for p in publics if p["fiabilite"] is not None]
    return jsonify(players=len(publics),
                   analyses=sum(p["analyses"] for p in publics),
                   pending=sum(1 for m in seances if m["etat"] in ("en attente", "en cours")),
                   fiabilite=round(sum(fiables) / len(fiables)) if fiables else None,
                   inbox=len(coach_inbox(user)))


@app.get("/api/coach/players")
@require_coach
def coach_joueurs(user):
    pids, _ = joueurs_du_coach(user["id"]) if user["role"] != "admin" else (None, None)
    with AUTH_LOCK:
        fiches = [dict(p) for p in AUTH.get("roster", [])]
    if pids is not None:
        fiches = [p for p in fiches if p["id"] in pids]
    return jsonify([fiche_publique(p) for p in sorted(fiches, key=lambda p: p["fullName"].lower())])


@app.post("/api/coach/players")
@require_coach
def coach_ajouter_joueur(user):
    data = request.get_json(silent=True) or {}
    nom = str(data.get("fullName") or "").strip()
    if len(nom) < 2:
        return jsonify(erreur="Indique le nom du joueur."), 400
    email = str(data.get("email") or "").strip().lower()
    if email:
        if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
            return jsonify(erreur="Adresse e-mail invalide."), 400
        if fiche_par_email(email):
            return jsonify(erreur="Cette fiche existe déjà dans l'effectif."), 409
    taille = data.get("heightCm")
    if taille not in (None, ""):
        try:
            taille = float(taille)
            if not 120 <= taille <= 230:
                return jsonify(erreur="Taille entre 120 et 230 cm."), 400
        except (TypeError, ValueError):
            return jsonify(erreur="Taille invalide."), 400
    else:
        taille = None
    compte = find_email(email) if email else None
    if compte and compte["role"] != "player":
        return jsonify(erreur="Cet e-mail appartient à un coach ou un admin."), 409
    with AUTH_LOCK:
        p = dict(id="p-" + uuid.uuid4().hex[:10], fullName=nom, email=email,
                 userId=compte["id"] if compte else None, coachId=user["id"],
                 heightCm=taille, hand=data.get("hand", "droite"),
                 level=data.get("level", "loisir"), club=data.get("club") or None,
                 notes=(data.get("notes") or "").strip() or None,
                 upcoming=data.get("upcoming") or [], createdAt=now_iso(), updatedAt=now_iso())
        AUTH["roster"].append(p)
        sauver_auth()
    log_activity(compte["id"] if compte else None, "joueur_ajoute", user["id"], nom)
    return jsonify(player=fiche_publique(p)), 201


@app.get("/api/coach/players/<pid>")
@require_coach
def coach_fiche_joueur(user, pid):
    p, err = fiche_autorisee(user, pid)
    if err:
        return err
    return jsonify(player=fiche_publique(p, True))


@app.patch("/api/coach/players/<pid>")
@require_coach
def coach_modifier_joueur(user, pid):
    p, err = fiche_autorisee(user, pid)
    if err:
        return err
    data = request.get_json(silent=True) or {}
    with AUTH_LOCK:
        for src, dst in (("fullName", "fullName"), ("hand", "hand"), ("level", "level"),
                         ("club", "club"), ("notes", "notes"), ("upcoming", "upcoming")):
            if src in data:
                p[dst] = data[src] or None if src == "notes" else data[src]
        if "heightCm" in data:
            h = data["heightCm"]
            if h in (None, ""):
                p["heightCm"] = None
            else:
                try:
                    h = float(h)
                    if not 120 <= h <= 230:
                        return jsonify(erreur="Taille entre 120 et 230 cm."), 400
                    p["heightCm"] = h
                except (TypeError, ValueError):
                    return jsonify(erreur="Taille invalide."), 400
        p["updatedAt"] = now_iso()
        # Le rattachement à un coach n'est modifiable que par l'admin.
        compte = AUTH["users"].get(p.get("userId"))
        if compte:
            if p.get("fullName"):
                compte["full_name"] = p["fullName"]
            compte["height_cm"] = p.get("heightCm")
            compte["hand"] = p.get("hand", "droite")
            compte["level"] = p.get("level", "loisir")
            compte["club"] = p.get("club")
        sauver_auth()
    log_activity(p.get("userId"), "joueur_modifie", user["id"], p["fullName"])
    return jsonify(player=fiche_publique(p))


def coach_inbox(user):
    """Analyses reçues des joueurs du coach ou créées par lui, jamais d'un autre coach."""
    items = []
    for m in SESSIONS.values():
        if not _ses_propres(m, user):
            continue
        manuel = m.get("resultat_manuel") or {}
        score = next((e.get("score") for e in reversed(manuel.get("etapes", []))
                      if e.get("score") is not None), None)
        for i, v in enumerate(m["videos"]):
            items.append(dict(id=f"{m['id']}:{v['id']}", sessionId=m["id"], videoId=v["id"],
                              title=m["nom"] if len(m["videos"]) == 1 else f"{m['nom']} — {v['label']}",
                              date=m["date"], etat=v["etat"], videoName=v["fichier"],
                              playerId=m.get("player_id"), playerName=nom_player(m),
                              fiabilite=fiabilite_session(m), score=score,
                              statut=manuel.get("statut"), coachNotes=manuel.get("coach_notes"),
                              label=v["label"]))
    return sorted(items, key=lambda x: x["date"], reverse=True)


@app.get("/api/coach/inbox")
@require_coach
def coach_boite_reception(user):
    return jsonify(coach_inbox(user))


@app.post("/api/coach/sessions")
@require_coach
def coach_importer_video(user):
    """Séance filmée privée, rattachée à un joueur de l'effectif du coach."""
    pid = (request.form.get("player_id") or "").strip()
    if not pid:
        return jsonify(erreur="Choisis un joueur de ton effectif."), 400
    p, err = fiche_autorisee(user, pid)
    if err:
        return err
    return _creer(user["id"], coach_id=user["id"], player_id=pid, prive=True)


@app.post("/api/coach/comparer")
@require_coach
def coach_comparer(user):
    """Compare deux analyses déjà présentes dans l'historique d'un même joueur."""
    data = request.get_json(silent=True) or {}
    ids = [data.get("a"), data.get("b")]
    if not all(isinstance(x, str) and x.count(":") == 1 for x in ids):
        return jsonify(erreur="Choisis deux analyses de l'historique."), 400
    if ids[0] == ids[1]:
        return jsonify(erreur="Choisis deux analyses différentes."), 400
    chemins, joueurs = [], []
    for ident in ids:
        sid, vid = ident.split(":")
        m = SESSIONS.get(sid)
        if not m or not _ses_propres(m, user):
            return jsonify(erreur="Analyse non autorisée."), 403
        v = next((x for x in m["videos"] if x["id"] == vid), None)
        if not v:
            return jsonify(erreur="Vue introuvable."), 404
        chemin = os.path.join(DATA, sid, vid, v["brute"])
        if not os.path.exists(chemin):
            return jsonify(erreur="Vidéo source introuvable."), 404
        chemins.append(chemin)
        pid, uid = m.get("player_id"), m.get("user_id")
        if not pid and uid:
            with AUTH_LOCK:
                fiche = next((p for p in AUTH.get("roster", []) if p.get("userId") == uid), None)
            pid = fiche["id"] if fiche else None
        joueurs.append(pid or uid or sid)
    if joueurs[0] != joueurs[1]:
        return jsonify(erreur="Les deux analyses doivent appartenir au même joueur."), 400
    try:
        from pipeline import comparer_vues
        resultat = comparer_vues(*chemins)
    except Exception:
        traceback.print_exc()
        return jsonify(erreur="Comparaison impossible : vidéos illisibles."), 500
    resultat["analyse_a"], resultat["analyse_b"] = ids
    return jsonify(resultat)


@app.put("/api/coach/sessions/<sid>/resultat")
@require_coach
def coach_resultat(user, sid):
    if sid not in SESSIONS:
        return jsonify(erreur="séance inconnue"), 404
    if not _ses_propres(SESSIONS[sid], user):
        return jsonify(erreur="séance non autorisée"), 403
    resultat, err = _enregistrer_resultat(SESSIONS[sid], request.get_json(silent=True) or {}, user)
    if err:
        return jsonify(erreur=err[0]), err[1]
    return jsonify(ok=True, resultatManuel=resultat)


@app.get("/api/notifications")
@require_auth
def mes_notifications(user):
    with AUTH_LOCK:
        return jsonify([n for n in AUTH["notifications"] if n["userId"] == user["id"]])


@app.post("/api/notifications/read")
@require_auth
def lire_notifications(user):
    data = request.get_json(silent=True) or {}
    ids = set(data.get("ids") or [])
    with AUTH_LOCK:
        for n in AUTH["notifications"]:
            if n["userId"] == user["id"] and (not ids or n["id"] in ids):
                n["read"] = True
        sauver_auth()
    return jsonify(ok=True)


@app.get("/api/admin/overview")
@require_admin
def admin_overview(user):
    with AUTH_LOCK:
        users = list(AUTH["users"].values())
        activity = AUTH["activity"][:50]
    return jsonify(
        accounts=len(users),
        activeAccounts=sum(1 for u in users if u.get("active", True)),
        sessions=len(SESSIONS),
        storage=sum(taille_dossier(os.path.join(DATA, s)) for s in SESSIONS),
        failures=sum(1 for m in SESSIONS.values() if m["etat"] in ("erreur", "interrompu")),
        activity=activity,
    )


@app.get("/api/admin/accounts")
@require_admin
def admin_comptes(user):
    with AUTH_LOCK:
        users = [public_user(u) for u in AUTH["users"].values()]
    for u in users:
        u["sessions"] = sum(1 for m in SESSIONS.values() if m.get("user_id") == u["id"])
    return jsonify(sorted(users, key=lambda x: x["createdAt"] or "", reverse=True))


@app.post("/api/admin/accounts")
@require_admin
def admin_creer_compte(user):
    data = request.get_json(silent=True) or {}
    role = data.get("role", "player")
    if role not in ROLES:
        return jsonify(erreur="Rôle invalide."), 400
    u, err = creer_compte(data, actor_id=user["id"], force_role=role)
    if err:
        return jsonify(erreur=err[0]), err[1]
    return jsonify(user=public_user(u)), 201


@app.patch("/api/admin/accounts/<uid>")
@require_admin
def admin_modifier_compte(user, uid):
    data = request.get_json(silent=True) or {}
    if uid == user["id"]:
        return jsonify(erreur="Tu ne peux pas modifier ton propre rôle ou statut ici."), 400
    with AUTH_LOCK:
        target = AUTH["users"].get(uid)
        if not target:
            return jsonify(erreur="Compte introuvable."), 404
        role_change = False
        if "role" in data:
            if data["role"] not in ROLES:
                return jsonify(erreur="Rôle invalide."), 400
            role_change = target["role"] != data["role"]
            target["role"] = data["role"]
        if "active" in data:
            target["active"] = bool(data["active"])
            log_activity(uid, "compte_reactive" if target["active"] else "compte_suspendu", user["id"])
        for src, dst in (("fullName", "full_name"), ("heightCm", "height_cm"), ("hand", "hand"), ("level", "level"), ("club", "club")):
            if src in data:
                target[dst] = data[src]
        fiche = sync_effectif_compte(target) if role_change else None
        if role_change:
            log_activity(uid, "role_modifie", user["id"],
                         f"{target['role']} · fiche {fiche['email']}")
        sauver_auth()
        return jsonify(user=public_user(target))


@app.post("/api/admin/accounts/<uid>/reset-password")
@require_admin
def admin_reset_password(user, uid):
    data = request.get_json(silent=True) or {}
    next_pw = data.get("password") or secrets.token_urlsafe(8)
    if len(next_pw) < 6:
        return jsonify(erreur="6 caractères minimum."), 400
    with AUTH_LOCK:
        target = AUTH["users"].get(uid)
        if not target:
            return jsonify(erreur="Compte introuvable."), 404
        target["password_hash"] = generate_password_hash(next_pw)
        for token, token_uid in list(AUTH["tokens"].items()):
            if token_uid == uid:
                AUTH["tokens"].pop(token, None)
        sauver_auth()
    log_activity(uid, "mot_de_passe_reinitialise", user["id"])
    return jsonify(ok=True, password=next_pw)


@app.delete("/api/admin/accounts/<uid>")
@require_admin
def admin_supprimer_compte(user, uid):
    if uid == user["id"]:
        return jsonify(erreur="Tu ne peux pas supprimer ton propre compte."), 400
    with AUTH_LOCK:
        target = AUTH["users"].pop(uid, None)
        if not target:
            return jsonify(erreur="Compte introuvable."), 404
        AUTH["emails"].pop(target["email"], None)
        for token, token_uid in list(AUTH["tokens"].items()):
            if token_uid == uid:
                AUTH["tokens"].pop(token, None)
        AUTH["notifications"] = [n for n in AUTH["notifications"] if n["userId"] != uid]
        sauver_auth()
    supprimer_sessions_utilisateur(uid)
    log_activity(uid, "compte_supprime", user["id"], target["email"])
    return jsonify(ok=True)


@app.get("/api/admin/history/<uid>")
@require_admin
def admin_historique(user, uid):
    with AUTH_LOCK:
        target = AUTH["users"].get(uid)
        if not target:
            return jsonify(erreur="Compte introuvable."), 404
        notifs = [n for n in AUTH["notifications"] if n["userId"] == uid]
        activity = [a for a in AUTH["activity"] if a["userId"] == uid]
    sessions = sorted((resume(m) for m in SESSIONS.values() if m.get("user_id") == uid),
                      key=lambda s: s["date"], reverse=True)
    return jsonify(user=public_user(target), sessions=sessions,
                   notifications=notifs[:100], activity=activity[:100])


@app.get("/api/admin/files")
@require_admin
def admin_fichiers(user):
    fichiers = []
    for sid, m in SESSIONS.items():
        owner = AUTH["users"].get(m.get("user_id"))
        for v in m["videos"]:
            d = os.path.join(DATA, sid, v["id"])
            if not os.path.isdir(d):
                continue
            for nom in os.listdir(d):
                p = os.path.join(d, nom)
                if not os.path.isfile(p):
                    continue
                ext = os.path.splitext(nom)[1].lower()
                kind = ("vidéo" if ext in (".mp4", ".mov", ".webm", ".avi") else
                        "image" if ext in (".jpg", ".jpeg", ".png", ".webp") else
                        "pdf" if ext == ".pdf" else "données")
                st = os.stat(p)
                fichiers.append(dict(sid=sid, vid=v["id"], name=nom, size=st.st_size,
                                     type=kind, date=datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
                                     owner=public_user(owner), session=m["nom"], label=v["label"],
                                     url=f"/files/{sid}/{v['id']}/{nom}"))
    return jsonify(sorted(fichiers, key=lambda f: f["date"], reverse=True))


@app.delete("/api/admin/files/<sid>/<vid>/<nom>")
@require_admin
def admin_supprimer_fichier(user, sid, vid, nom):
    nom = os.path.basename(nom)
    if sid not in SESSIONS:
        return jsonify(erreur="séance inconnue"), 404
    p = os.path.join(DATA, sid, vid, nom)
    if not os.path.isfile(p):
        return jsonify(erreur="fichier introuvable"), 404
    os.remove(p)
    log_activity(SESSIONS[sid].get("user_id"), "fichier_supprime", user["id"], f"{sid}/{vid}/{nom}")
    return jsonify(ok=True)


def _enregistrer_resultat(m, data, user):
    """Le coach n'enregistre que ses remarques ; les scores viennent du pipeline."""
    etapes = data.get("etapes") or []
    if len(etapes) != 8:
        return None, ("Il faut exactement 8 étapes.", 400)
    # Tout score reçu est volontairement ignoré : il est recalculé côté frontal
    # à partir des jugements de resultat.json (correct / surveiller / erreur).
    propres = [dict(score=None, comment=str(e.get("comment") or "")[:400]) for e in etapes]
    statut = data.get("statut")
    if not statut:  # anciens appels : seul le statut canonique était envoyé
        statut = "terminee" if data.get("status") == "terminee" else "brouillon"
    if statut not in WORKFLOW_STATUTS:
        return None, ("Statut invalide.", 400)
    m["resultat_manuel"] = dict(status=STATUT_CANONIQUE[statut], statut=statut, etapes=propres,
                                coach_notes=(data.get("coachNotes") or "").strip() or None,
                                updated_at=now_iso(), updated_by=user["id"])
    sauver(m["id"])
    if statut in ("terminee", "validee"):
        cibles = {m.get("user_id")}
        fiche = fiche_par_id(m.get("player_id")) if m.get("player_id") else None
        if fiche and fiche.get("userId"):
            cibles.add(fiche["userId"])
        for uid_ in cibles - {None}:
            notify_user(uid_, "resultat", f"Résultat disponible : {m['nom']}",
                        "Les scores IA des 8 étapes et les remarques du coach sont publiés.", m["id"])
    log_activity(m.get("user_id"), "analyse_terminee" if statut in ("terminee", "validee")
                 else "analyse_en_analyse", user["id"], f"{m['nom']} · {statut}")
    return m["resultat_manuel"], None


@app.put("/api/admin/sessions/<sid>/resultat")
@require_admin
def admin_resultat(user, sid):
    if sid not in SESSIONS:
        return jsonify(erreur="séance inconnue"), 404
    resultat, err = _enregistrer_resultat(SESSIONS[sid], request.get_json(silent=True) or {}, user)
    if err:
        return jsonify(erreur=err[0]), err[1]
    return jsonify(ok=True, resultatManuel=resultat)


def _dossier_bilan(sid, vid):
    """Crée le bilan PDF à la demande : le pipeline fournit resultat.json, pas le PDF."""
    dossier = os.path.join(DATA, sid, vid)
    if os.path.exists(os.path.join(dossier, "bilan.pdf")):
        return dossier, None
    vue = next((w for w in SESSIONS[sid]["videos"] if w["id"] == vid), None)
    if vue is None or vue["etat"] != "terminé":
        return dossier, (jsonify(erreur="analyse non terminée"), 404)
    try:
        from rapport import construire
        resultat = json.load(open(os.path.join(dossier, "resultat.json"), encoding="utf-8"))
        construire(resultat, SESSIONS[sid], vue, dossier, os.path.join(dossier, "bilan.pdf"))
    except Exception as e:
        traceback.print_exc()
        return dossier, (jsonify(erreur=f"Bilan impossible : {e}"), 500)
    return dossier, None


@app.get("/api/sessions/<sid>/<vid>/bilan.pdf")
def bilan(sid, vid):
    """Bilan PDF mesuré, comparé aux références Top 100 ATP."""
    if sid not in SESSIONS: return jsonify(erreur="séance inconnue"), 404
    m = SESSIONS[sid]
    if m.get("prive"):
        u = current_user()
        if not u or not _ses_propres(m, u): return jsonify(erreur="Accès privé."), 403
    dossier, erreur = _dossier_bilan(sid, vid)
    if erreur: return erreur
    v = next(w for w in m["videos"] if w["id"] == vid)
    propre = "".join(c if (c.isalnum() or c in " -_") else "_" for c in f"Bilan {m['nom']} {v['label']}")
    return send_from_directory(dossier, "bilan.pdf", as_attachment=True,
                               download_name=propre.strip().replace(" ", "_")+".pdf")


def _retirer_entree(sid, vid):
    """Retire un service (ou une vue) d'une séance : le repérage se trompe parfois, et
    aucun critère de mesure ne distingue un geste à vide d'un vrai service."""
    if sid not in SESSIONS: return jsonify(erreur="séance inconnue"), 404
    m = SESSIONS[sid]
    if m["etat"] == "en cours": return jsonify(erreur="analyse en cours"), 409
    v = next((w for w in m["videos"] if w["id"] == vid), None)
    if v is None: return jsonify(erreur="entrée inconnue"), 404
    if len(m["videos"]) <= 1:
        return jsonify(erreur="C'est la seule entrée de la séance : supprime la séance entière."), 409
    m["videos"].remove(v)
    d = os.path.join(DATA, sid, vid)
    for _ in range(3):
        shutil.rmtree(d, ignore_errors=True)
        if not os.path.exists(d): break
        time.sleep(0.4)
    if m.get("mode") == "services":                 # on renumérote pour ne pas laisser de trou
        for n, w in enumerate(m["videos"], start=1):
            if w["label"].startswith("Service "): w["label"] = f"Service {n}"
    sauver(sid)
    log_activity(m.get("user_id"), "analyse_supprimee", None, f"{m['nom']} — {v['label']}")
    return jsonify(ok=True, restants=len(m["videos"]), fichiers_restants=os.path.exists(d))


@app.delete("/api/sessions/<sid>/<vid>")
def retirer_entree(sid, vid):
    return _retirer_entree(sid, vid)


@app.delete("/api/me/sessions/<sid>/<vid>")
@require_auth
def retirer_ma_seance(user, sid, vid):
    if user["role"] == "coach": return jsonify(erreur="Suppression réservée à l'admin."), 403
    if sid not in SESSIONS: return jsonify(erreur="séance inconnue"), 404
    if not _ses_propres(SESSIONS[sid], user): return jsonify(erreur="séance non autorisée"), 403
    return _retirer_entree(sid, vid)


def _supprimer(sid):
    if sid not in SESSIONS: return jsonify(erreur="séance inconnue"), 404
    if SESSIONS[sid]["etat"] == "en cours": return jsonify(erreur="analyse en cours"), 409
    log_activity(SESSIONS[sid].get("user_id"), "analyse_supprimee", None, SESSIONS[sid]["nom"])
    SESSIONS.pop(sid)
    d = os.path.join(DATA, sid)
    for essai in range(3):           # sous Windows, une vidéo encore ouverte par un lecteur
        shutil.rmtree(d, ignore_errors=True)   # bloque la suppression de son fichier
        if not os.path.exists(d): break
        time.sleep(0.4)
    restants = [os.path.join(r, f) for r, _, fs in os.walk(d) for f in fs] if os.path.exists(d) else []
    if restants: print(f"  séance {sid} retirée mais {len(restants)} fichier(s) encore sur le disque "
                       f"(fermez le lecteur vidéo) : {restants[0]}", flush=True)
    return jsonify(ok=True, fichiers_restants=len(restants))


@app.delete("/api/sessions/<sid>")
def supprimer(sid):
    return _supprimer(sid)


@app.delete("/api/me/sessions/<sid>")
@require_auth
def supprimer_ma_seance(user, sid):
    if user["role"] == "coach": return jsonify(erreur="Suppression réservée à l'admin."), 403
    if sid not in SESSIONS: return jsonify(erreur="séance inconnue"), 404
    if not _ses_propres(SESSIONS[sid], user): return jsonify(erreur="séance non autorisée"), 403
    return _supprimer(sid)


@app.delete("/api/admin/sessions/<sid>")
@require_admin
def supprimer_seance_admin(user, sid):
    return _supprimer(sid)


@app.get("/files/<sid>/<vid>/<nom>")
def fichier(sid, vid, nom):
    if sid not in SESSIONS or not vid.startswith("v") or not vid[1:].isdigit(): return jsonify(erreur="introuvable"), 404
    if SESSIONS[sid].get("prive"):
        u = current_user()
        if not u or not _ses_propres(SESSIONS[sid], u): return jsonify(erreur="Accès privé."), 403
    dossier = os.path.join(DATA, sid, vid)
    if nom == "bilan.pdf":                 # généré à la demande depuis resultat.json
        dossier, erreur = _dossier_bilan(sid, vid)
        if erreur: return erreur
    if request.args.get("dl") == "1":      # téléchargement : nom de fichier lisible (séance + vue)
        m = SESSIONS[sid]; lab = next((v["label"] for v in m["videos"] if v["id"] == vid), vid)
        propre = "".join(c if (c.isalnum() or c in " -_") else "_" for c in f"{m['nom']} {lab}").strip().replace(" ", "_")
        return send_from_directory(dossier, nom, as_attachment=True,
                                   download_name=f"{propre}_{nom}")
    return send_from_directory(dossier, nom, conditional=True)   # conditional : déplacement dans la vidéo


charger_auth()
charger()
if __name__ == "__main__":
    app.run(port=5000, debug=True, use_reloader=False)