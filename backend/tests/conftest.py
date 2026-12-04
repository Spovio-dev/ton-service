"""Préparation commune aux tests du backend.

`SPOVIO_DATA` est fixé AVANT le premier import de `app` : le module crée son dossier
de séances à l'import. Sans ça, les tests écriraient dans `backend/data/`.

`mediapipe`, `matplotlib` et `imageio-ffmpeg` ne sont pas nécessaires : le pipeline
les importe tardivement, uniquement dans les fonctions qui en ont besoin.
"""
import os
import sys
import tempfile

import numpy as np
import pytest

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND not in sys.path:
    sys.path.insert(0, BACKEND)

_RACINE_TESTS = tempfile.mkdtemp(prefix="spovio_tests_")
os.environ["SPOVIO_DATA"] = os.path.join(_RACINE_TESTS, "data")
# Base isolée : les tests ne doivent jamais lire/écrire la base de l'application réelle.
os.environ["SPOVIO_DB"] = os.path.join(_RACINE_TESTS, "spovio.db")

# Les comptes sont sauvegardés dans un fichier : il doit être isolé lui aussi,
# sinon un compte créé par un test persiste dans le fichier de l'application réelle.
import base_donnees as _bd  # noqa: E402  (disponible grâce à sys.path ci-dessus)
_bd.FICHIER_USERS = os.path.join(_RACINE_TESTS, "utilisateurs.json")
if os.path.exists(_bd.FICHIER_USERS):
    os.remove(_bd.FICHIER_USERS)
_bd.USERS_DB.clear()
_bd._charger_utilisateurs()


# ---------------------------------------------------------------- données synthétiques
def pose_service(n=80):
    """Pose 2D synthétique d'un service main droite, vue de côté.

    Seuls les points utiles sont renseignés (nez, épaules, coudes, poignets, hanches,
    genoux, chevilles) : les autres restent NaN, ce qui vérifie au passage que le
    pipeline sait combler un point jamais détecté. Le poignet droit monte jusqu'à
    y = 40 au milieu de la séquence (contact), puis redescend.
    """
    P = np.full((n, 33, 3), np.nan, np.float32)
    u = np.linspace(0.0, 1.0, n)
    for i in range(n):
        y_poignet = 180.0 - 140.0*np.sin(np.pi*u[i])
        points = {
            0: (100.0, 70.0),                                  # nez
            11: (88.0, 100.0), 12: (112.0, 100.0),             # épaules
            13: (78.0, 140.0), 14: (122.0, 140.0),             # coudes
            15: (72.0, 180.0), 16: (128.0, y_poignet),         # poignets
            23: (92.0, 170.0), 24: (108.0, 170.0),             # hanches
            25: (92.0, 230.0), 26: (108.0, 230.0),             # genoux
            27: (92.0, 290.0), 28: (108.0, 290.0),             # chevilles
        }
        for j, (x, y) in points.items():
            P[i, j] = (x, y, 0.0)
    return P


def resultat_complet():
    """Un `resultat.json` complet et valide, construit par le pipeline réel."""
    import pipeline as pl

    M = pl.metriques(pose_service(), 30.0, 1.8)
    dep, _ = pl.detecter_etapes(M, 30.0)
    etapes = pl.construire_etapes(M, dep, 30.0)
    return dict(
        vue_auto="Latérale",
        orientation=dict(largeur_epaules_sur_tronc=0.4, signe_epaules_px=2.0),
        mesures=dict(taille_cm=180.0, echelle_cm_par_px=round(M["m_px"]*100, 3),
                     fiable_poignet=True,
                     contact_m=etapes[5]["mesures"]["hauteur_poignet_m"],
                     contact_x_taille=etapes[5]["mesures"].get("contact_x_taille"),
                     saut_cm=12.0, arabesque_cm=25.0, vitesse_poignet_max_ms=8.5),
        fps=30.0, images=len(M["XY"]), duree=round(len(M["XY"])/30.0, 2),
        main="droite", pose_detectee=1.0,
        nettoyage=dict(vue="entiere", bandes_noires="640x480 -> 640x480", temps="service 0.0-2.7 s"),
        diagnostic=dict(part_hauteur=0.6, joueur_suivi=1.0, bras_instable=0.05,
                        bras_lanceur_instable=0.05, angles_douteux=[]),
        etapes=etapes,
        calcul=dict(modele="full", cible_fps=30.0, mode_video=False, pas=1),
    )


_USERS_BASE = None


@pytest.fixture(autouse=True)
def etat_propre():
    """Isole chaque test : base vidée et comptes de démarrage restaurés."""
    global _USERS_BASE
    import app as app_module
    import base_donnees as bd

    with app_module.app.app_context():
        if _USERS_BASE is None:
            _USERS_BASE = dict(bd.USERS_DB)
        bd.db.drop_all()
        bd.db.create_all()
        bd.USERS_DB.clear()
        bd.USERS_DB.update(_USERS_BASE)
        bd.init_app_auth(app_module.app)
    app_module.SESSIONS.clear()
    yield
    app_module.SESSIONS.clear()


@pytest.fixture()
def pose():
    return pose_service()


@pytest.fixture()
def resultat():
    return resultat_complet()
