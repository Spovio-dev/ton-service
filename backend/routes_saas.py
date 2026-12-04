"""Routes SaaS : comptes, invitations, abonnements, audit, notifications, partages.

Enregistrées par ``register_saas_routes(app)`` depuis ``app.py`` pour garder ce dernier
lisible. Toutes les routes métier utilisent ``scope_organisation``.
"""

import hashlib
from datetime import datetime, timedelta

from flask import jsonify, request, current_app, g, send_from_directory

from base_donnees import (
    db, bcrypt, USERS_DB, User, Membership, Organization, Club, Team, AthleteProfile,
    FEATURE_AVAILABILITY, _sauver_utilisateurs,
)
from securite import (
    erreur, erreur_standard, scope_organisation, exige_roles, dans_organisation,
    signer_token, verifier_token, signer_fichier, verifier_fichier, signer_partage,
    verifier_partage, audit,
)
from abonnements import abonnement_de, resume as resume_abonnement, PLANS

SALT_RESET = "spovio-reset"
SALT_EMAIL = "spovio-email"
SALT_INVIT = "spovio-invitation"


def _corps():
    return request.get_json(force=True, silent=True) or {}


def _email():
    return (getattr(g, "user_id", None) or "").lower()


def _user(email):
    return User.query.filter_by(email=email.lower()).first()


def _org_courante():
    orgs = getattr(g, "org_ids", None)
    if isinstance(orgs, set) and orgs:
        return sorted(orgs)[0]
    return "org-default"


def _envoyer_email(email, sujet, texte):
    """En développement, le lien est écrit dans les logs (pas de SMTP configuré)."""
    current_app.logger.info("EMAIL %s <%s> : %s", sujet, email, texte)


def _hash_token(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def register_saas_routes(app):
    # ------------------------------------------------------------------ profils
    @app.get("/api/profil/moi")
    @scope_organisation
    def profil_moi():
        email = _email()
        profil = AthleteProfile.query.filter_by(user_id=email).first()
        return jsonify(ok=True, email=email, role=getattr(g, "role", None),
                       organisations=sorted(getattr(g, "org_ids") or []),
                       profil=_profil_json(profil) if profil else None,
                       taille_cm=profil.taille if profil else None)

    @app.patch("/api/profil/moi")
    @scope_organisation
    def modifier_profil_moi():
        email = _email()
        profil = AthleteProfile.query.filter_by(user_id=email).first()
        if profil is None:
            orgs = getattr(g, "org_ids") or {"org-default"}
            profil = AthleteProfile(id=email, user_id=email, organisation_id=sorted(orgs)[0],
                                    nom_complet=email)
            db.session.add(profil)
        return _appliquer_profil(profil, _corps())

    @app.get("/api/profil/athlete/<athlete_id>")
    @scope_organisation
    def lire_profil_athlete(athlete_id):
        profil = AthleteProfile.query.get(athlete_id)
        if profil is None or not dans_organisation(profil.organisation_id):
            return erreur_standard(404)
        return jsonify(ok=True, profil=_profil_json(profil))

    @app.patch("/api/profil/athlete/<athlete_id>")
    @scope_organisation
    def modifier_profil_athlete(athlete_id):
        profil = AthleteProfile.query.get(athlete_id)
        if profil is None or not dans_organisation(profil.organisation_id):
            return erreur_standard(404)
        if getattr(g, "role") == "athlete" and profil.user_id != _email():
            return erreur_standard(403)
        return _appliquer_profil(profil, _corps())

    @app.get("/api/athletes")
    @scope_organisation
    def lister_athletes():
        query = AthleteProfile.query
        orgs = getattr(g, "org_ids")
        if orgs is not None:
            query = query.filter(AthleteProfile.organisation_id.in_(orgs))
        if getattr(g, "role") == "coach":
            query = query.filter(AthleteProfile.entraineur_id == _email())
        return jsonify(ok=True, athletes=[_profil_json(p) for p in query.order_by(AthleteProfile.nom_complet).all()])

    # ------------------------------------------------------------------ utilisateurs
    @app.get("/api/utilisateurs")
    @scope_organisation
    @exige_roles("club_admin", "coach")
    def lister_utilisateurs():
        query = User.query
        orgs = getattr(g, "org_ids")
        if orgs is not None:
            query = query.filter(Membership.organisation_id.in_(orgs))
        users = query.order_by(User.email).all()
        return jsonify(ok=True, utilisateurs=[_user_json(u) for u in users])

    @app.post("/api/utilisateurs")
    @scope_organisation
    @exige_roles("club_admin")
    def creer_utilisateur():
        data = _corps()
        email = str(data.get("email", "")).strip().lower()
        password = str(data.get("password", ""))
        role = str(data.get("role", "athlete")).lower()
        if not email or len(password) < 8 or role not in ("athlete", "coach", "club_admin"):
            return erreur("VALIDATION", "Email, mot de passe (8 car.) et rôle valide requis.", 400)
        if email in USERS_DB:
            return erreur("DEJA_EXISTANT", "Cette adresse existe déjà.", 409)
        pwd_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        USERS_DB[email] = dict(password_hash=pwd_hash, role=role, club_id=data.get("club_id", ""))
        _sauver_utilisateurs()
        db.session.add(User(id=email, email=email, password_hash=pwd_hash, actif=True))
        db.session.add(Membership(user_id=email, organisation_id=data.get("organisation_id") or _org_courante(),
                                  role=role))
        db.session.commit()
        audit("creation", "utilisateur", email)
        return jsonify(ok=True, utilisateur=_user_json(_user(email))), 201

    @app.patch("/api/utilisateurs/<email>")
    @scope_organisation
    @exige_roles("club_admin")
    def modifier_utilisateur(email):
        email = email.lower()
        u = _user(email)
        if u is None or not _peut_gerer(email):
            return erreur_standard(404)
        data = _corps()
        if "actif" in data:
            u.actif = bool(data["actif"])
        if "role" in data:
            m = Membership.query.filter_by(user_id=email, actif=True).first()
            if m and data["role"] in ("athlete", "coach", "club_admin", "super_admin"):
                m.role = data["role"]
            if email in USERS_DB:
                USERS_DB[email]["role"] = data["role"]
        db.session.commit()
        _sauver_utilisateurs()
        audit("modification", "utilisateur", email)
        return jsonify(ok=True, utilisateur=_user_json(u))

    @app.delete("/api/utilisateurs/<email>")
    @scope_organisation
    @exige_roles("club_admin")
    def desactiver_utilisateur(email):
        email = email.lower()
        u = _user(email)
        if u is None or not _peut_gerer(email):
            return erreur_standard(404)
        u.actif = False
        db.session.commit()
        audit("desactivation", "utilisateur", email)
        return jsonify(ok=True)

    # ------------------------------------------------------------------ organisations / clubs / équipes
    @app.get("/api/organisations/<org_id>")
    @scope_organisation
    def lire_organisation(org_id):
        if not dans_organisation(org_id):
            return erreur_standard(404)
        o = Organization.query.get(org_id)
        return jsonify(ok=True, organisation=_org_json(o)) if o else erreur_standard(404)

    @app.patch("/api/organisations/<org_id>")
    @scope_organisation
    @exige_roles("club_admin")
    def modifier_organisation(org_id):
        if not dans_organisation(org_id):
            return erreur_standard(404)
        o = Organization.query.get(org_id)
        if o is None:
            return erreur_standard(404)
        data = _corps()
        if "nom" in data:
            o.nom = str(data["nom"])
        if "description" in data:
            o.description = data["description"]
        db.session.commit()
        audit("modification", "organisation", org_id)
        return jsonify(ok=True, organisation=_org_json(o))

    @app.delete("/api/organisations/<org_id>")
    @scope_organisation
    @exige_roles("super_admin")
    def supprimer_organisation(org_id):
        o = Organization.query.get(org_id)
        if o is None:
            return erreur_standard(404)
        db.session.delete(o)
        db.session.commit()
        audit("suppression", "organisation", org_id)
        return jsonify(ok=True)

    @app.get("/api/clubs")
    @scope_organisation
    def lister_clubs():
        orgs = getattr(g, "org_ids")
        q = Club.query
        if orgs is not None:
            q = q.filter(Club.organisation_id.in_(orgs))
        return jsonify(ok=True, clubs=[dict(id=c.id, nom=c.nom, organisation_id=c.organisation_id,
                                            description=c.description)
                                       for c in q.order_by(Club.nom).all()])

    @app.post("/api/clubs")
    @scope_organisation
    @exige_roles("club_admin")
    def creer_club():
        data = _corps()
        org = data.get("organisation_id") or _org_courante()
        if not dans_organisation(org):
            return erreur_standard(403)
        if not data.get("nom"):
            return erreur("VALIDATION", "Le nom du club est requis.", 400)
        c = Club(id=data.get("id") or "club-" + str(hash(data["nom"]))[:8], nom=data["nom"],
                 organisation_id=org, description=data.get("description"))
        db.session.add(c)
        db.session.commit()
        audit("creation", "club", c.id)
        return jsonify(ok=True, club=dict(id=c.id, nom=c.nom, organisation_id=c.organisation_id)), 201

    @app.patch("/api/clubs/<club_id>")
    @scope_organisation
    @exige_roles("club_admin")
    def modifier_club(club_id):
        c = Club.query.get(club_id)
        if c is None or not dans_organisation(c.organisation_id):
            return erreur_standard(404)
        data = _corps()
        if "nom" in data:
            c.nom = str(data["nom"])
        if "description" in data:
            c.description = data["description"]
        db.session.commit()
        return jsonify(ok=True, club=dict(id=c.id, nom=c.nom, organisation_id=c.organisation_id))

    @app.delete("/api/clubs/<club_id>")
    @scope_organisation
    @exige_roles("club_admin")
    def supprimer_club(club_id):
        c = Club.query.get(club_id)
        if c is None or not dans_organisation(c.organisation_id):
            return erreur_standard(404)
        db.session.delete(c)
        db.session.commit()
        audit("suppression", "club", club_id)
        return jsonify(ok=True)

    @app.get("/api/equipes")
    @scope_organisation
    def lister_equipes():
        orgs = getattr(g, "org_ids")
        q = Team.query
        if orgs is not None:
            q = q.filter(Team.organisation_id.in_(orgs))
        return jsonify(ok=True, equipes=[dict(id=t.id, nom=t.nom, sport=t.sport, club_id=t.club_id,
                                              organisation_id=t.organisation_id, entraîneur_id=t.entraîneur_id)
                                         for t in q.order_by(Team.nom).all()])

    @app.post("/api/equipes")
    @scope_organisation
    @exige_roles("club_admin", "coach")
    def creer_equipe():
        data = _corps()
        org = data.get("organisation_id") or _org_courante()
        if not dans_organisation(org):
            return erreur_standard(403)
        if not data.get("nom"):
            return erreur("VALIDATION", "Le nom de l'équipe est requis.", 400)
        t = Team(id=data.get("id") or "team-" + str(hash(data["nom"]))[:8], nom=data["nom"],
                 sport=data.get("sport", "tennis"), organisation_id=org,
                 club_id=data.get("club_id"), entraîneur_id=_email())
        db.session.add(t)
        db.session.commit()
        audit("creation", "equipe", t.id)
        return jsonify(ok=True, equipe=dict(id=t.id, nom=t.nom)), 201

    @app.patch("/api/equipes/<team_id>")
    @scope_organisation
    @exige_roles("club_admin", "coach")
    def modifier_equipe(team_id):
        t = Team.query.get(team_id)
        if t is None or not dans_organisation(t.organisation_id):
            return erreur_standard(404)
        data = _corps()
        for champ in ("nom", "sport", "club_id"):
            if champ in data:
                setattr(t, champ, data[champ])
        db.session.commit()
        return jsonify(ok=True, equipe=dict(id=t.id, nom=t.nom))

    @app.delete("/api/equipes/<team_id>")
    @scope_organisation
    @exige_roles("club_admin")
    def supprimer_equipe(team_id):
        t = Team.query.get(team_id)
        if t is None or not dans_organisation(t.organisation_id):
            return erreur_standard(404)
        db.session.delete(t)
        db.session.commit()
        return jsonify(ok=True)

    # ------------------------------------------------------------------ invitations
    @app.get("/api/invitations")
    @scope_organisation
    @exige_roles("club_admin", "coach")
    def lister_invitations():
        from base_donnees import InvitationToken
        orgs = getattr(g, "org_ids")
        q = InvitationToken.query
        if orgs is not None:
            q = q.filter(InvitationToken.organisation_id.in_(orgs))
        return jsonify(ok=True, invitations=[dict(id=i.id, email=i.email_cible, role=i.rôle_ciblé,
                                                  organisation_id=i.organisation_id,
                                                  expiration=i.expiré_le.isoformat(timespec="seconds"))
                                             for i in q.order_by(InvitationToken.expiré_le.desc()).all()])

    @app.post("/api/invitations")
    @scope_organisation
    @exige_roles("club_admin", "coach")
    def creer_invitation():
        from base_donnees import InvitationToken
        data = _corps()
        email = str(data.get("email", "")).strip().lower()
        role = str(data.get("role", "athlete")).lower()
        if not email or role not in ("athlete", "coach", "club_admin"):
            return erreur("VALIDATION", "Email et rôle valide requis.", 400)
        org = data.get("organisation_id") or _org_courante()
        if not dans_organisation(org):
            return erreur_standard(403)
        token = signer_token(dict(email=email, role=role, org=org), SALT_INVIT, duree=7 * 24 * 3600)
        db.session.add(InvitationToken(
            id=str(hash(token))[:12], organisation_id=org, rôle_ciblé=role, email_cible=email,
            token=_hash_token(token), expiré_le=datetime.utcnow() + timedelta(days=7)))
        db.session.commit()
        lien = f"/connexion?invitation={token}"
        _envoyer_email(email, "Invitation SPOVIO", f"Rejoignez SPOVIO : {lien}")
        audit("invitation", "utilisateur", email)
        return jsonify(ok=True, token=token, lien=lien), 201

    @app.post("/api/invitations/accepter")
    def accepter_invitation():
        data = _corps()
        token = str(data.get("token", ""))
        donnees = verifier_token(token, SALT_INVIT, duree=7 * 24 * 3600)
        if not donnees:
            return erreur("INVITATION_INVALIDEE", "Ce lien d'invitation est invalide ou expiré.", 400)
        email = str(donnees.get("email", "")).lower()
        role = donnees.get("role", "athlete")
        org = donnees.get("org", "org-default")
        if email in USERS_DB:
            return erreur("DEJA_EXISTANT", "Un compte existe déjà avec cet e-mail. Connecte-toi.", 409)
        password = str(data.get("password", ""))
        if len(password) < 8:
            return erreur("VALIDATION", "Mot de passe : au moins 8 caractères.", 400)
        pwd_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        USERS_DB[email] = dict(password_hash=pwd_hash, role=role, club_id="")
        _sauver_utilisateurs()
        db.session.add(User(id=email, email=email, password_hash=pwd_hash, actif=True, email_verifie=True))
        db.session.add(Membership(user_id=email, organisation_id=org, role=role))
        db.session.commit()
        from flask_login import login_user
        from base_donnees import UserSimple
        login_user(UserSimple(email))
        return jsonify(ok=True, email=email, role=role)

    @app.delete("/api/invitations/<invitation_id>")
    @scope_organisation
    @exige_roles("club_admin", "coach")
    def revoquer_invitation(invitation_id):
        from base_donnees import InvitationToken
        inv = InvitationToken.query.get(invitation_id)
        if inv is None or not dans_organisation(inv.organisation_id):
            return erreur_standard(404)
        inv.révoqué_le = datetime.utcnow()
        db.session.commit()
        return jsonify(ok=True)

    # ------------------------------------------------------------------ mot de passe / e-mail
    @app.post("/api/mot-de-passe/demande")
    def demande_reset():
        from base_donnees import PasswordResetToken
        email = str(_corps().get("email", "")).strip().lower()
        u = _user(email)
        if u is None:
            return jsonify(ok=True)  # ne révèle pas l'existence du compte
        token = signer_token(dict(email=email), SALT_RESET, duree=3600)
        db.session.add(PasswordResetToken(user_id=u.id, token_hash=_hash_token(token),
                                          expiration=datetime.utcnow() + timedelta(hours=1)))
        db.session.commit()
        _envoyer_email(email, "Réinitialisation du mot de passe SPOVIO",
                       f"/mot-de-passe/reinitialise?token={token}")
        return jsonify(ok=True)

    @app.post("/api/mot-de-passe/reinitialise")
    def reinitialise_reset():
        from base_donnees import PasswordResetToken
        data = _corps()
        token = str(data.get("token", ""))
        password = str(data.get("password", ""))
        if len(password) < 8:
            return erreur("VALIDATION", "Mot de passe : au moins 8 caractères.", 400)
        donnees = verifier_token(token, SALT_RESET, duree=3600)
        row = PasswordResetToken.query.filter_by(token_hash=_hash_token(token), utilisé_le=None).first()
        if not donnees or row is None or row.expiration < datetime.utcnow():
            return erreur("TOKEN_INVALID", "Ce lien de réinitialisation est invalide ou expiré.", 400)
        email = donnees["email"]
        pwd_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        u = _user(email)
        if u is None:
            return erreur_standard(404)
        u.password_hash = pwd_hash
        if email in USERS_DB:
            USERS_DB[email]["password_hash"] = pwd_hash
        row.utilisé_le = datetime.utcnow()
        db.session.commit()
        _sauver_utilisateurs()
        return jsonify(ok=True)

    @app.post("/api/email/verification-demande")
    @scope_organisation
    def demande_verification():
        from base_donnees import EmailVerificationToken
        email = _email()
        token = signer_token(dict(email=email), SALT_EMAIL, duree=24 * 3600)
        db.session.add(EmailVerificationToken(user_id=email, token_hash=_hash_token(token),
                                              expiration=datetime.utcnow() + timedelta(days=1)))
        db.session.commit()
        _envoyer_email(email, "Vérifie ton e-mail SPOVIO", f"/email/verifie?token={token}")
        return jsonify(ok=True)

    @app.get("/api/email/verifie/<token>")
    def verifie_email(token):
        from base_donnees import EmailVerificationToken
        donnees = verifier_token(token, SALT_EMAIL, duree=24 * 3600)
        row = EmailVerificationToken.query.filter_by(token_hash=_hash_token(token), utilisé_le=None).first()
        if not donnees or row is None:
            return erreur("TOKEN_INVALID", "Lien de vérification invalide ou expiré.", 400)
        u = _user(donnees["email"])
        if u is None:
            return erreur_standard(404)
        u.email_verifie = True
        row.utilisé_le = datetime.utcnow()
        db.session.commit()
        return jsonify(ok=True)

    # ------------------------------------------------------------------ abonnement / audit / notifications
    @app.get("/api/abonnement")
    @scope_organisation
    def abonnement():
        return jsonify(ok=True, abonnement=resume_abonnement(_org_courante()))

    @app.patch("/api/abonnement")
    @scope_organisation
    @exige_roles("super_admin")
    def changer_abonnement():
        data = _corps()
        org = data.get("organisation_id") or _org_courante()
        plan = str(data.get("plan", "")).lower()
        if plan not in PLANS:
            return erreur("PLAN_INCONNU", f"Plan inconnu. Choisis : {', '.join(PLANS)}.", 400)
        sub = abonnement_de(org)
        sub.plan = plan
        sub.statut = data.get("statut", sub.statut)
        if data.get("fin"):
            try:
                sub.fin = datetime.fromisoformat(data["fin"])
            except ValueError:
                return erreur("VALIDATION", "Date de fin invalide.", 400)
        db.session.commit()
        audit("changement_plan", "abonnement", org, details=f"{sub.plan} -> {plan}")
        return jsonify(ok=True, abonnement=resume_abonnement(org))

    @app.get("/api/audit")
    @scope_organisation
    @exige_roles("club_admin")
    def consulter_audit():
        from base_donnees import AuditLog
        orgs = getattr(g, "org_ids")
        q = AuditLog.query
        if orgs is not None:
            q = q.filter(AuditLog.organisation_id.in_(orgs))
        return jsonify(ok=True, evenements=[dict(id=a.id, action=a.action, ressource=a.ressource_type,
                                                 ressource_id=a.ressource_id, résultat=a.résultat,
                                                 utilisateur=a.utilisateur_id,
                                                 date=a.créé_le.isoformat(timespec="seconds") if a.créé_le else None)
                                            for a in q.order_by(AuditLog.créé_le.desc()).limit(200).all()])

    @app.get("/api/notifications")
    @scope_organisation
    def notifications():
        from base_donnees import Notification
        n = Notification.query.filter_by(user_id=_email()).order_by(Notification.créé_le.desc()).limit(50).all()
        return jsonify(ok=True, notifications=[dict(id=x.id, titre=x.titre, message=x.message,
                                                    type=x.type, lu=x.lu, lien=x.lien,
                                                    date=x.créé_le.isoformat(timespec="seconds"))
                                               for x in n])

    @app.post("/api/notifications/<notif_id>/lu")
    @scope_organisation
    def marquer_notification_lue(notif_id):
        from base_donnees import Notification
        n = Notification.query.get(notif_id)
        if n is None or n.user_id != _email():
            return erreur_standard(404)
        n.lu = True
        db.session.commit()
        return jsonify(ok=True)

    @app.get("/api/features/admin")
    @scope_organisation
    @exige_roles("super_admin")
    def features_admin():
        from base_donnees import FeatureFlag
        config = dict(FEATURE_AVAILABILITY)
        for f in FeatureFlag.query.all():
            config[f.cle] = dict(statut=f.statut, catégorie=f.catégorie or "",
                                 description=f.description or "")
        return jsonify(ok=True, features=config)

    @app.put("/api/features/admin/<cle>")
    @scope_organisation
    @exige_roles("super_admin")
    def modifier_feature(cle):
        from base_donnees import FeatureFlag
        data = _corps()
        statut = str(data.get("statut", "")).upper()
        if statut not in ("AVAILABLE", "IN_DEVELOPMENT", "COMING_SOON", "DISABLED"):
            return erreur("VALIDATION", "Statut invalide.", 400)
        f = FeatureFlag.query.get(cle)
        if f is None:
            base = FEATURE_AVAILABILITY.get(cle, {})
            f = FeatureFlag(cle=cle, description=base.get("description"), catégorie=base.get("catégorie"))
            db.session.add(f)
        f.statut = statut
        f.mis_a_jour_le = datetime.utcnow()
        db.session.commit()
        audit("feature_flag", "fonctionnalite", cle, details=statut)
        return jsonify(ok=True, cle=cle, statut=statut)

    # ------------------------------------------------------------------ fichiers signés / partages
    @app.get("/api/fichiers/<token>")
    def fichier_signe(token):
        donnees = verifier_fichier(token)
        if donnees is None:
            return erreur("LIEN_EXPIRE", "Ce lien de fichier est invalide ou expiré.", 403)
        dossier = __import__("os").path.join(app.config["SPOVIO_DATA_DIR"], donnees["s"], donnees["v"])
        try:
            return send_from_directory(dossier, donnees["n"], conditional=True)
        except Exception:
            return erreur_standard(404)

    @app.post("/api/fichiers/<sid>/<vid>/<nom>/lien")
    @scope_organisation
    def lien_fichier(sid, vid, nom):
        from app import instantane, session_visible  # import tardif : évite le cycle
        meta = instantane(sid)
        if meta is None or not session_visible(meta):
            return erreur_standard(404)
        return jsonify(ok=True, token=signer_fichier(sid, vid, nom),
                       url=f"/api/fichiers/{signer_fichier(sid, vid, nom)}")

    @app.post("/api/partages")
    @scope_organisation
    def creer_partage():
        from app import instantane, session_visible
        data = _corps()
        sid, vid = data.get("sid"), data.get("vid", "v1")
        meta = instantane(sid) if sid else None
        if meta is None or not session_visible(meta):
            return erreur_standard(404)
        token = signer_partage(sid, vid)
        audit("partage", "analyse", sid)
        return jsonify(ok=True, token=token, url=f"/api/partages/{token}"), 201

    @app.get("/api/partages/<token>")
    def lire_partage(token):
        from app import instantane
        donnees = verifier_partage(token)
        if not donnees:
            return erreur("LIEN_EXPIRE", "Ce lien de partage est invalide ou expiré.", 403)
        meta = instantane(donnees["s"])
        if meta is None:
            return erreur_standard(404)
        vue = next((v for v in meta.get("videos", []) if v["id"] == donnees["v"]), None)
        if vue is None:
            return erreur_standard(404)
        return jsonify(ok=True, nom=meta.get("nom"), date=meta.get("date"),
                       vue=vue.get("label"), resultat=vue.get("resultat"))

    # ------------------------------------------------------------------ RGPD
    @app.get("/api/mes-donnees")
    @scope_organisation
    def mes_donnees():
        email = _email()
        from base_donnees import Analysis, AnalysisShare, AuditLog
        return jsonify(ok=True, email=email,
                       utilisateur=_user_json(_user(email)),
                       appartenances=[dict(organisation=m.organisation_id, role=m.role, actif=m.actif)
                                      for m in Membership.query.filter_by(user_id=email).all()],
                       profils=[_profil_json(p) for p in AthleteProfile.query.filter_by(user_id=email).all()],
                       analyses=[dict(id=a.id, titre=a.titre, mode=a.mode, etat=a.etat)
                                 for a in Analysis.query.filter_by(coach_id=email).all()],
                       partages=[dict(id=s.id, analyse=s.analysis_id, permissions=s.permissions)
                                 for s in AnalysisShare.query.filter_by(user_id=email).all()],
                       audit=[dict(action=a.action, date=a.créé_le.isoformat())
                              for a in AuditLog.query.filter_by(utilisateur_id=email).all()])

    @app.delete("/api/mon-compte")
    @scope_organisation
    def supprimer_mon_compte():
        from base_donnees import (AnalysisShare, PasswordResetToken,
                                  EmailVerificationToken, Notification, AuditLog)
        email = _email()
        u = _user(email)
        if u is None:
            return erreur_standard(404)
        USERS_DB.pop(email, None)
        _sauver_utilisateurs()
        for modele, colonne in (
            (Membership, "user_id"), (AthleteProfile, "user_id"), (AnalysisShare, "user_id"),
            (PasswordResetToken, "user_id"), (EmailVerificationToken, "user_id"),
            (Notification, "user_id"), (AuditLog, "utilisateur_id"),
        ):
            for ligne in modele.query.filter_by(**{colonne: email}).all():
                db.session.delete(ligne)
        db.session.delete(u)
        db.session.commit()
        from flask_login import logout_user
        logout_user()
        return jsonify(ok=True)


# ---------------------------------------------------------------- utilitaires locaux
def _profil_json(p):
    return dict(id=p.id, user_id=p.user_id, organisation_id=p.organisation_id,
                club_id=p.club_id, équipe_id=p.équipe_id, nom=p.nom_complet,
                taille=p.taille, poids=p.poids, sport=p.sport, position=p.position,
                niveau=p.niveau, entraineur_id=p.entraineur_id,
                photo=p.profil_photo)


def _appliquer_profil(profil, data):
    champs = dict(nom_complet="nom", taille="taille", poids="poids", sport="sport",
                  position="position", niveau="niveau", profil_photo="photo",
                  entraineur_id="entraineur_id", club_id="club_id")
    for attribut, cle in champs.items():
        if cle in data:
            setattr(profil, attribut, data[cle])
    if profil.taille is not None and not (120 <= float(profil.taille) <= 230):
        return erreur("VALIDATION", "La taille doit être comprise entre 120 et 230 cm.", 400)
    db.session.commit()
    audit("modification", "profil_athlete", profil.id)
    return jsonify(ok=True, profil=_profil_json(profil))


def _user_json(u):
    if u is None:
        return None
    mems = Membership.query.filter_by(user_id=u.id, actif=True).all()
    return dict(id=u.id, email=u.email, actif=bool(u.actif), email_verifie=bool(u.email_verifie),
                role=mems[0].role if mems else "athlete",
                organisations=[m.organisation_id for m in mems])


def _org_json(o):
    return dict(id=o.id, nom=o.nom, description=o.description,
                membres=Membership.query.filter_by(organisation_id=o.id, actif=True).count())


def _peut_gerer(email):
    if getattr(g, "role") == "super_admin":
        return True
    orgs = getattr(g, "org_ids") or set()
    return any(m.organisation_id in orgs for m in Membership.query.filter_by(user_id=email, actif=True).all())
