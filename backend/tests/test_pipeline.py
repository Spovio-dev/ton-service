"""Tests du cœur du pipeline, sans MediaPipe ni matplotlib.

On vérifie ce qui a causé des plantages réels : arrondis de NaN, JSON non strict,
signaux troués (articulation jamais vue), vidéo trop courte, et cohérence des 8 étapes.
"""
import json
import math

import numpy as np
import pytest

import pipeline as pl


# ---------------------------------------------------------------- robustesse des nombres
def test_rond_ne_plante_jamais_sur_nan():
    assert pl._rond(np.nan) is None
    assert pl._rond(np.inf) is None
    assert pl._rond(-np.inf) is None
    assert pl._rond(None) is None
    assert pl._rond("abc") is None
    assert pl._rond(3.456, 2) == 3.46
    assert pl._rond(np.float32(2.6)) == 3
    assert isinstance(pl._rond(np.float64(3.0)), int)


def test_nombre_formatte_ou_non_mesure():
    assert pl._nombre(12.4) == "12"
    assert pl._nombre(np.nan) == "non mesuré"
    assert pl._nombre(None) == "non mesuré"
    assert pl._nombre(1.234, "{:.2f}", " m") == "1.23 m"


def test_json_propre_convertit_numpy_et_nan():
    brut = {"a": np.float32("nan"), "b": [np.int64(2), np.bool_(True)],
            "c": np.array([1.0, np.inf]), "d": {"e": 1.5}}
    propre = pl._json_propre(brut)
    assert propre == {"a": None, "b": [2, True], "c": [1.0, None], "d": {"e": 1.5}}
    # c'est exactement ce que le navigateur sait lire
    assert json.loads(json.dumps(propre, allow_nan=False))["a"] is None


# ---------------------------------------------------------------- signaux troués
def test_fill_comble_les_trous():
    x = np.array([1.0, np.nan, np.nan, 4.0])
    assert np.allclose(pl._fill(x), [1, 2, 3, 4])
    assert np.allclose(pl._fill(np.array([np.nan, 2.0, np.nan])), [2, 2, 2])
    assert np.isnan(pl._fill(np.array([np.nan, np.nan]))).all()


def test_metriques_ne_rend_aucun_nan(pose):
    # le coude gauche n'est JAMAIS vu : le pipeline doit se rabattre sur les hanches
    pose[:, 13, :] = np.nan
    M = pl.metriques(pose, 30.0, 1.8)
    for cle, valeur in M.items():
        if isinstance(valeur, np.ndarray):
            assert np.isfinite(valeur).all(), cle
        elif isinstance(valeur, float):
            assert math.isfinite(valeur), cle
    assert M["couverture"] == 1.0
    assert M["m_px"] and M["m_px"] > 0
    assert math.isfinite(M["stature_px"]) and M["stature_px"] > 0


def test_metriques_exige_une_pose_detectee(pose):
    vide = np.full_like(pose, np.nan)
    with pytest.raises(ValueError, match="Joueur non détecté"):
        pl.metriques(vide, 30.0, 1.8)


# ---------------------------------------------------------------- les 8 étapes
def test_detecter_etapes_coherent(pose):
    M = pl.metriques(pose, 30.0, 1.8)
    dep, ph = pl.detecter_etapes(M, 30.0)
    assert len(dep) == 9
    assert dep[-1] == len(pose)
    assert all(b >= a for a, b in zip(dep, dep[1:]))       # instants croissants
    assert dep[5] == int(np.argmin(M["XY"][:, M["hit"], 1]))
    assert ph.shape == (len(pose),) and ph.max() == 7


def test_video_trop_courte_est_refusee():
    M = dict(XY=np.zeros((3, 33, 2)), hit=16, toss=15, knee=np.zeros(3), body=100.0, speed=np.zeros(3))
    with pytest.raises(ValueError, match="trop courte"):
        pl.detecter_etapes(M, 30.0)


def test_poignet_jamais_vu_est_refuse():
    M = dict(XY=np.full((30, 33, 2), np.nan), hit=16, toss=15, knee=np.full(30, 170.0),
             body=100.0, speed=np.zeros(30))
    with pytest.raises(ValueError, match="Poignet non détecté"):
        pl.detecter_etapes(M, 30.0)


# ---------------------------------------------------------------- commentaires et étapes
def test_plage():
    assert pl._plage(np.nan, 0, 10, 2) == "na"
    assert pl._plage(None, 0, 10, 2) == "na"
    assert pl._plage(5, 0, 10, 2) == "correct"
    assert pl._plage(11, 0, 10, 2) == "surveiller"
    assert pl._plage(15, 0, 10, 2) == "erreur"


@pytest.mark.parametrize("k", range(8))
def test_commentaires_supportent_les_angles_manquants(k):
    angles = {"coude": np.nan, "epaule": None, "tronc": np.nan, "coude_lanceur": np.nan,
              "genou_raq": np.nan, "genou_opp": np.nan, "hanche_raq": np.nan, "hanche_opp": np.nan}
    out = pl.commentaires(k, angles, {}, douteux=frozenset())
    assert out and all(c["statut"] in ("correct", "surveiller", "erreur", "na") for c in out)
    assert any(c["statut"] == "na" for c in out)


def test_commentaires_douteux_non_juges():
    angles = {"coude": 100.0, "tronc": 10.0, "genou_raq": 160.0, "genou_opp": 160.0}
    out = pl.commentaires(3, angles, {}, douteux=frozenset({"coude"}))
    coude = next(c for c in out if "Coude" in c["titre"])
    assert coude["statut"] == "na" and coude["fiable"] is False


def test_construire_etapes_est_json_strict(resultat):
    etapes = resultat["etapes"]
    assert len(etapes) == 8
    assert [e["numero"] for e in etapes] == list(range(1, 9))
    for e in etapes:
        assert e["nom"] and e["nom_en"]
        assert e["fin"] >= e["temps"]
        assert len(e["tuiles"]) == len(pl.ANGLES)
        for valeur in e["angles"].values():
            assert valeur is None or isinstance(valeur, int)
    # aucun NaN ne doit atteindre le navigateur
    json.dumps(pl._json_propre(resultat), allow_nan=False)


def test_couture_double_reconnait_deux_vues():
    gauche = np.zeros((120, 160, 3), np.uint8)
    droite = np.full((120, 160, 3), 255, np.uint8)
    double = np.hstack([gauche, droite])
    assert pl._couture_double(double)[0] is True
    assert pl._couture_double(np.zeros((360, 640, 3), np.uint8))[0] is False
