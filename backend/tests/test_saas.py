"""Tests de la couche SaaS : sécurité, RBAC, quotas, comptes, tokens, notifications."""

import io
import os

import pytest


ADMIN = "admin@spovio.local"
COACH = "coach@spovio.local"
ATHLETE_A = "athlete.a@spovio.local"
ATHLETE_B = "athlete.b@spovio.local"


@pytest.fixture()
def srv(tmp_path):
    import app as app_module

    app_module.SESSIONS.clear()
    app_module.app.config.update(TESTING=True)
    app_module.DATA = str(tmp_path / "data")
    app_module.app.config["SPOVIO_DATA_DIR"] = app_module.DATA
    os.makedirs(app_module.DATA, exist_ok=True)
    return app_module


@pytest.fixture()
def client(srv):
    with srv.app.test_client() as c:
        yield c


def connecter(c, email):
    with c.session_transaction() as sess:
        sess["_user_id"] = email
        sess["_fresh"] = True


def creer_compte(srv, email, role, org="org-default", entraineur=None):
    """Crée un compte + membership (+ profil athlète) directement en base."""
    import bcrypt
    from base_donnees import (db, USERS_DB, User, Membership, AthleteProfile, _sauver_utilisateurs)

    with srv.app.app_context():
        pwd = bcrypt.hashpw(b"motdepasse123", bcrypt.gensalt()).decode()
        USERS_DB[email] = dict(password_hash=pwd, role=role, club_id="")
        _sauver_utilisateurs()
        if not User.query.get(email):
            u = User(id=email, email=email, password_hash=pwd, actif=True)
            u.password_hash = pwd
            db.session.add(u)
        if not Membership.query.filter_by(user_id=email, organisation_id=org).first():
            db.session.add(Membership(user_id=email, organisation_id=org, role=role, actif=True))
        if role == "athlete" and not AthleteProfile.query.get(email):
            db.session.add(AthleteProfile(
                id=email, user_id=email, organisation_id=org,
                nom_complet=email.split("@")[0], taille=180.0,
                entraineur_id=entraineur))
        db.session.commit()


def seance(srv, proprietaire, athlete=None, org="org-default", etats=("terminé",)):
    videos = [dict(id=f"v{i+1}", label=f"Vue {i+1}", fichier="x.mp4", brute="brute.mp4",
                   crop="auto", etat=e, etape="", progression=0.0, erreur=None)
              for i, e in enumerate(etats)]
    sid = f"s{len(srv.SESSIONS) + 1:07d}"
    m = dict(id=sid, nom="Test", date="2026-01-01T10:00:00", etat="terminé",
             garder_temps=True, taille_cm=180.0, mode="vues", videos=videos,
             proprietaire_id=proprietaire, organisation_id=org, athlete_id=athlete)
    srv.SESSIONS[sid] = m
    return sid


# ------------------------------------------------------------------ sécurité
@pytest.mark.parametrize("chemin", [
    "/api/sessions", "/api/sessions/inconnu", "/api/admin/dashboard",
    "/api/coach/dashboard", "/api/abonnement", "/api/notifications",
    "/api/profil/moi", "/api/athletes", "/api/audit", "/api/mes-donnees",
    "/files/inconnu/v1/x.mp4",
])
def test_routes_protegees_sans_session(client, chemin):
    r = client.get(chemin)
    assert r.status_code == 401, chemin
    corps = r.get_json()
    assert corps["ok"] is False
    assert corps["code"] == "AUTH_REQUIRED"
    assert corps["message"] == corps["erreur"]


def test_format_erreur_uniforme(client, srv):
    connecter(client, ADMIN)
    r = client.get("/api/route-inexistante")
    assert r.status_code == 404
    assert set(("ok", "code", "message", "erreur")) <= set(r.get_json())

    r = client.post("/api/ping")  # méthode interdite
    assert r.status_code == 405
    assert r.get_json()["code"] == "METHODE_INTERDITE"


def test_acces_hors_perimetre_renvoie_404(client, srv):
    creer_compte(srv, ATHLETE_A, "athlete")
    creer_compte(srv, ATHLETE_B, "athlete")
    sid = seance(srv, ATHLETE_B, athlete=ATHLETE_B)

    connecter(client, ATHLETE_A)
    assert client.get(f"/api/sessions/{sid}").status_code == 404
    assert client.get(f"/api/sessions/{sid}/flux").status_code == 404
    assert client.delete(f"/api/sessions/{sid}").status_code == 404
    assert sid not in [s["id"] for s in client.get("/api/sessions").get_json()]

    connecter(client, ATHLETE_B)
    assert client.get(f"/api/sessions/{sid}").status_code == 200


def test_coach_voit_ses_athletes_uniquement(client, srv):
    creer_compte(srv, COACH, "coach")
    creer_compte(srv, ATHLETE_A, "athlete", entraineur=COACH)
    creer_compte(srv, ATHLETE_B, "athlete", entraineur="autre.coach@spovio.local")
    mienne = seance(srv, COACH, athlete=ATHLETE_A)
    etrangere = seance(srv, ATHLETE_B, athlete=ATHLETE_B)

    connecter(client, COACH)
    ids = [s["id"] for s in client.get("/api/sessions").get_json()]
    assert mienne in ids
    assert etrangere not in ids
    athletes = client.get("/api/athletes").get_json()["athletes"]
    assert [a["id"] for a in athletes] == [ATHLETE_A]


def test_admin_voit_tout(client, srv):
    creer_compte(srv, ATHLETE_A, "athlete")
    sid = seance(srv, ATHLETE_A, athlete=ATHLETE_A)
    connecter(client, ADMIN)
    assert sid in [s["id"] for s in client.get("/api/sessions").get_json()]
    assert client.get("/api/admin/dashboard").status_code == 200


def test_athlete_ne_peut_pas_acceder_au_dashboard_admin(client, srv):
    creer_compte(srv, ATHLETE_A, "athlete")
    connecter(client, ATHLETE_A)
    assert client.get("/api/admin/dashboard").status_code == 403
    assert client.get("/api/coach/dashboard").status_code == 403


def test_url_fichier_signede_expiree(client, srv):
    from securite import signer_fichier, verifier_fichier

    with srv.app.app_context():
        token = signer_fichier("abc12345", "v1", "etape_1.jpg")
        assert verifier_fichier(token)["s"] == "abc12345"
        assert verifier_fichier(token + "x") is None
    assert client.get(f"/api/fichiers/{token}").status_code == 404

    dossier = os.path.join(srv.DATA, "abc12345", "v1")
    os.makedirs(dossier, exist_ok=True)
    with open(os.path.join(dossier, "etape_1.jpg"), "wb") as fh:
        fh.write(b"image")
    assert client.get(f"/api/fichiers/{token}").status_code == 200


def test_lien_fichier_refuse_une_seance_etrangere(client, srv):
    creer_compte(srv, ATHLETE_A, "athlete")
    sid = seance(srv, ATHLETE_B, athlete=ATHLETE_B)
    connecter(client, ATHLETE_A)
    r = client.post(f"/api/fichiers/{sid}/v1/x.mp4/lien")
    assert r.status_code == 404


# ------------------------------------------------------------------ quota
def test_quota_depasse(client, srv):
    connecter(client, ADMIN)
    r = client.post("/api/sessions", data={"videos": _video(), "taille_cm": "180"})
    assert r.status_code == 400  # le quota est vérifié avant la validation du fichier

    from base_donnees import db, UsageEvent, Subscription
    with srv.app.app_context():
        sub = Subscription.query.filter_by(organisation_id="org-default").first()
        for i in range(3):
            db.session.add(UsageEvent(organisation_id="org-default", analyse_id=f"q{i}"))
        db.session.commit()
        assert sub is not None

    r = client.post("/api/sessions", data={"videos": _video(), "taille_cm": "180"})
    assert r.status_code == 429
    assert r.get_json()["code"] == "QUOTA_EXCEEDED"
    assert "Quota atteint" in r.get_json()["message"]


def test_abonnement_expire(client, srv):
    from base_donnees import db, Subscription
    with srv.app.app_context():
        sub = Subscription.query.filter_by(organisation_id="org-default").first()
        sub.statut = "expirée"
        db.session.commit()
    connecter(client, ADMIN)
    r = client.post("/api/sessions", data={"videos": _video(), "taille_cm": "180"})
    assert r.status_code == 402
    assert r.get_json()["code"] == "ABONNEMENT_EXPIRE"


def test_get_abonnement(client):
    connecter(client, ADMIN)
    r = client.get("/api/abonnement")
    assert r.status_code == 200
    a = r.get_json()["abonnement"]
    assert a["plan"] == "gratuit"
    assert a["quota"]["analyses"] == 3
    assert a["usage"]["analyses"] >= 0


def _video(nom="service.mp4", octets=b"pas une vraie video"):
    return (io.BytesIO(octets), nom)


# ------------------------------------------------------------------ comptes
def test_invitation_et_token_usage_unique(client, srv):
    connecter(client, ADMIN)
    r = client.post("/api/invitations", json={"email": "invite@spovio.local", "role": "athlete"})
    assert r.status_code == 201, r.get_json()
    token = r.get_json()["token"]
    assert "invitation=" in r.get_json()["lien"]

    r = client.post("/api/invitations/accepter", json={"token": token, "password": "motdepasse123"})
    assert r.status_code == 200, r.get_json()
    # Le token et l'e-mail ne sont réutilisables ni l'un ni l'autre.
    assert client.post("/api/invitations/accepter", json={
        "token": token, "password": "motdepasse123"}).status_code == 409


def test_reset_mot_de_passe_token_usage_unique(client, srv):
    from securite import signer_token

    import hashlib
    from datetime import datetime, timedelta
    from base_donnees import db, PasswordResetToken
    with srv.app.app_context():
        token = signer_token({"email": ADMIN}, "spovio-reset", duree=3600)
        db.session.add(PasswordResetToken(
            user_id=ADMIN, token_hash=hashlib.sha256(token.encode()).hexdigest(),
            expiration=datetime.utcnow() + timedelta(hours=1)))
        db.session.commit()
    r = client.post("/api/mot-de-passe/reinitialise", json={
        "token": token, "password": "nouveaumotdepasse"})
    assert r.status_code == 200, r.get_json()
    # Le même token ne peut pas servir deux fois.
    r = client.post("/api/mot-de-passe/reinitialise", json={
        "token": token, "password": "unautremotdepasse"})
    assert r.status_code == 400
    assert r.get_json()["code"] == "TOKEN_INVALID"


def test_demande_reset_ne_revele_pas_le_compte(client):
    assert client.post("/api/mot-de-passe/demande", json={"email": "inconnu@x.local"}).status_code == 200


def test_profil_pre_rempli(client, srv):
    creer_compte(srv, ATHLETE_A, "athlete")
    connecter(client, ATHLETE_A)
    r = client.get("/api/profil/moi")
    assert r.status_code == 200
    assert r.get_json()["taille_cm"] == 180.0

    r = client.patch("/api/profil/moi", json={"niveau": "avancé", "position": "gaucher"})
    assert r.status_code == 200
    assert r.get_json()["profil"]["niveau"] == "avancé"


def test_export_et_suppression_compte(client, srv):
    creer_compte(srv, ATHLETE_A, "athlete")
    connecter(client, ATHLETE_A)
    assert client.get("/api/mes-donnees").status_code == 200
    assert client.delete("/api/mon-compte").status_code == 200
    assert client.get("/api/profil/moi").status_code == 401


# ------------------------------------------------------------------ admin
def test_feature_flags_modifiables(client):
    connecter(client, ADMIN)
    r = client.get("/api/features")
    assert r.get_json()["demo_mode"] is True
    r = client.put("/api/features/admin/FOREHAND", json={"statut": "AVAILABLE"})
    assert r.status_code == 200
    assert client.get("/api/features").get_json()["features"]["FOREHAND"]["statut"] == "AVAILABLE"


def test_notifications(client, srv):
    from base_donnees import db, Notification
    with srv.app.app_context():
        db.session.add(Notification(user_id=ADMIN, titre="Analyse terminée", message="Service 1",
                                    type="analyse", lien="/seances/abc"))
        db.session.commit()
    connecter(client, ADMIN)
    r = client.get("/api/notifications")
    assert r.status_code == 200
    n = r.get_json()["notifications"][0]
    assert n["titre"] == "Analyse terminée"
    assert client.post(f"/api/notifications/{n['id']}/lu").status_code == 200
    assert client.get("/api/notifications").get_json()["notifications"][0]["lu"] is True


def test_audit_accessible_aux_admins(client, srv):
    connecter(client, ADMIN)
    assert client.get("/api/audit").status_code == 200
    creer_compte(srv, ATHLETE_A, "athlete")
    connecter(client, ATHLETE_A)
    assert client.get("/api/audit").status_code == 403
