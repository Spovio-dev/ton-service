"""Tests de l'API Flask : validation des envois, états de séance, flux SSE.

Aucune vidéo réelle n'est nécessaire : les refus (format, taille, nombre de fichiers)
se produisent avant tout décodage.
"""
import io
import json
import os

import pytest


@pytest.fixture()
def srv(tmp_path, monkeypatch):
    """Le module `app` avec un dossier de données isolé et un état propre."""
    import app as app_module

    monkeypatch.setattr(app_module, "DATA", str(tmp_path / "data"))
    os.makedirs(app_module.DATA, exist_ok=True)
    app_module.SESSIONS.clear()
    app_module.app.config.update(TESTING=True)
    return app_module


@pytest.fixture()
def client(srv):
    """Client connecté en super_admin : les routes métier exigent une session."""
    with srv.app.test_client() as c:
        with c.session_transaction() as sess:
            sess["_user_id"] = os.environ.get("SPOVIO_ADMIN_EMAIL", "admin@spovio.local")
            sess["_fresh"] = True
        yield c


@pytest.fixture()
def client_anon(srv):
    """Client anonyme, pour vérifier les 401 sur les routes protégées."""
    with srv.app.test_client() as c:
        yield c


def _video(nom="service.mp4", octets=b"pas une vraie video"):
    return (io.BytesIO(octets), nom)


# ---------------------------------------------------------------- socle
def test_ping(client):
    r = client.get("/api/ping")
    assert r.status_code == 200
    assert r.get_json() == {"ok": True}


def test_liste_vide(client):
    r = client.get("/api/sessions")
    assert r.status_code == 200
    assert r.get_json() == []


def test_seance_inconnue(client):
    assert client.get("/api/sessions/inconnu").status_code == 404
    assert client.get("/api/sessions/inconnu/flux").status_code == 404
    assert client.delete("/api/sessions/inconnu").status_code == 404


def test_fichier_invalide_refuse(client):
    # vid ne commence pas par « v » + chiffres : aucune traversée de dossier possible
    assert client.get("/files/s/toto/etape_1.jpg").status_code == 404


# ---------------------------------------------------------------- création : validation
def test_creation_sans_fichier(client):
    r = client.post("/api/sessions", data={"taille_cm": "180"})
    assert r.status_code == 400
    assert "Aucune vidéo" in r.get_json()["erreur"]


def test_extension_refusee(client):
    r = client.post("/api/sessions", data={"videos": _video("notes.txt"), "taille_cm": "180"})
    assert r.status_code == 400
    assert "format non pris en charge" in r.get_json()["erreur"]


def test_taille_obligatoire(client):
    r = client.post("/api/sessions", data={"videos": _video()})
    assert r.status_code == 400
    assert "taille du joueur" in r.get_json()["erreur"]


def test_taille_hors_bornes(client):
    r = client.post("/api/sessions", data={"videos": _video(), "taille_cm": "95"})
    assert r.status_code == 400
    assert "entre 120 et 230" in r.get_json()["erreur"]


def test_trop_de_fichiers(client):
    fichiers = [(io.BytesIO(b"x"), f"v{i}.mp4") for i in range(5)]
    r = client.post("/api/sessions", data={"videos": fichiers, "taille_cm": "180"},
                    content_type="multipart/form-data")
    assert r.status_code == 400
    assert "4 vidéos maximum" in r.get_json()["erreur"]


def test_video_illisible_refusee_et_dossier_nettoye(client, srv):
    r = client.post("/api/sessions", data={"videos": _video(), "taille_cm": "180"})
    assert r.status_code == 400
    assert "illisible" in r.get_json()["erreur"]
    # aucune séance fantôme, aucun dossier partiel
    assert srv.SESSIONS == {}
    assert os.listdir(srv.DATA) == []


def test_reperage_sans_video(client):
    assert client.post("/api/services").status_code == 400


def test_comparaison_exige_deux_videos(client):
    r = client.post("/api/comparer", data={"videos": _video()})
    assert r.status_code == 400
    assert "exactement deux" in r.get_json()["erreur"]


# ---------------------------------------------------------------- états et flux
def _seance(srv, etats, mode="vues"):
    sid = "abc12345"
    videos = [dict(id=f"v{i+1}", label=f"Vue {i+1}", fichier="x.mp4", brute="brute.mp4", crop="auto",
                   etat=e, etape="", progression=0.0, erreur=None) for i, e in enumerate(etats)]
    m = dict(id=sid, nom="Test", date="2026-01-01T10:00:00", etat="en cours", garder_temps=True,
             taille_cm=180.0, mode=mode, videos=videos)
    m["etat"] = srv.etat_seance(m)
    srv.SESSIONS[sid] = m
    return m


def test_etat_seance(srv):
    assert srv.etat_seance({"videos": []}) == "erreur"
    assert srv.etat_seance({"videos": [{"etat": "en attente"}]}) == "en cours"
    assert srv.etat_seance({"videos": [{"etat": "terminé"}]}) == "terminé"
    # une entrée terminée reste utilisable même si une autre a échoué
    assert srv.etat_seance({"videos": [{"etat": "terminé"}, {"etat": "erreur"}]}) == "terminé"
    assert srv.etat_seance({"videos": [{"etat": "erreur"}, {"etat": "interrompu"}]}) == "interrompu"
    assert srv.etat_seance({"videos": [{"etat": "erreur"}]}) == "erreur"


def test_liste_et_detail(client, srv):
    _seance(srv, ["terminé", "erreur"])
    liste = client.get("/api/sessions").get_json()
    assert len(liste) == 1
    assert liste[0]["vues"] == [{"label": "Vue 1", "etat": "terminé"},
                                {"label": "Vue 2", "etat": "erreur"}]
    detail = client.get("/api/sessions/abc12345")
    assert detail.status_code == 200
    assert detail.get_json()["etat"] == "terminé"


def test_suppression_refusee_pendant_analyse(client, srv):
    _seance(srv, ["en cours"])
    assert client.delete("/api/sessions/abc12345").status_code == 409
    assert client.delete("/api/sessions/abc12345/v1").status_code == 409


def test_retirer_la_derniere_entree_est_refuse(client, srv):
    _seance(srv, ["terminé"])
    r = client.delete("/api/sessions/abc12345/v1")
    assert r.status_code == 409
    assert "seule entrée" in r.get_json()["erreur"]


def test_retirer_une_entree_recalcule_letat(client, srv):
    _seance(srv, ["terminé", "erreur"])
    r = client.delete("/api/sessions/abc12345/v1")
    assert r.status_code == 200
    assert r.get_json()["etat"] == "erreur"          # plus de « terminé » sans résultat
    assert srv.SESSIONS["abc12345"]["videos"][0]["label"] == "Vue 2"


def test_flux_sse_envoie_letat_final_puis_se_ferme(client, srv):
    _seance(srv, ["terminé"])
    r = client.get("/api/sessions/abc12345/flux")
    assert r.status_code == 200
    assert r.mimetype == "text/event-stream"
    corps = r.get_data(as_text=True)
    lignes = [l for l in corps.splitlines() if l.startswith("data: ")]
    assert len(lignes) == 1
    charge = json.loads(lignes[0][len("data: "):])
    assert charge["etat"] == "terminé"
    assert charge["videos"][0]["id"] == "v1"


def test_bilan_refuse_si_analyse_non_terminee(client, srv):
    _seance(srv, ["erreur"])
    assert client.get("/api/sessions/abc12345/v1/bilan.pdf").status_code == 404


def test_ancien_resultat_avec_nan_est_nettoye(client, srv):
    """Une analyse d'avant le correctif écrit `NaN` : la réponse doit rester du JSON valide."""
    _seance(srv, ["terminé"])
    d = os.path.join(srv.DATA, "abc12345", "v1")
    os.makedirs(d)
    with open(os.path.join(d, "resultat.json"), "w", encoding="utf-8") as fh:
        fh.write('{"valeur": NaN, "autre": Infinity, "ok": 1}')
    r = client.get("/api/sessions/abc12345")
    assert r.status_code == 200
    assert "NaN" not in r.get_data(as_text=True)
    assert "Infinity" not in r.get_data(as_text=True)
    resultat = r.get_json()["videos"][0]["resultat"]
    assert resultat == {"valeur": None, "autre": None, "ok": 1}
