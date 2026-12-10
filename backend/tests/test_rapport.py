"""Tests du bilan PDF : verdicts et génération réelle du fichier."""
import math
import os

import rapport


def test_mes_ignore_les_valeurs_non_finies():
    res = {"mesures": {"a": 1.5, "b": float("nan"), "c": None, "d": "2"}}
    assert rapport._mes(res, "a") == 1.5
    assert rapport._mes(res, "b") is None
    assert rapport._mes(res, "c") is None
    assert rapport._mes(res, "d") is None
    assert rapport._mes(res, "absente") is None


def test_ang_sur_etape_absente():
    assert rapport._ang({}, 3, "coude") is None
    assert rapport._ang({"etapes": [{"angles": {"coude": float("nan")}}]}, 1, "coude") is None
    assert rapport._ang({"etapes": [{"angles": {"coude": 95.0}}]}, 1, "coude") == 95.0


def test_evaluer_tous_les_parametres(resultat):
    lignes = rapport.evaluer(resultat)
    assert len(lignes) == len(rapport.PARAMETRES)
    for cat, lib, instant, mesure, ref, verdict, couleur, fiab in lignes:
        assert cat in ("Positionnels", "Angulaires", "Temporels", "Vitesses")
        assert isinstance(lib, str) and lib
        assert isinstance(verdict, str) and verdict
        assert fiab in ("A", "B", "C", "—")
    # les paramètres que la 2D ne peut pas mesurer sont annoncés comme tels
    nonmes = [l for l in lignes if l[5].startswith("Non évaluable")]
    assert nonmes
    assert all(l[3] == "Non mesurable avec cette vidéo" for l in nonmes)


def test_evaluer_ecarte_le_bras_mal_suivi(resultat):
    resultat["diagnostic"]["angles_douteux"] = ["coude", "epaule"]
    lignes = rapport.evaluer(resultat)
    ecartes = [l for l in lignes if "écarté" in l[3]]
    assert ecartes
    assert all(l[5].startswith("Non évaluable") for l in ecartes)


def test_evaluer_supporte_les_anciennes_analyses():
    res = {"mesures": {}, "diagnostic": {}, "etapes": [{} for _ in range(8)]}
    lignes = rapport.evaluer(res)
    assert len(lignes) == len(rapport.PARAMETRES)
    assert all(l[5] == "Non évaluable" for l in lignes if l[3].startswith("Non mesurable"))


def test_construire_ecrit_un_pdf_valide(resultat, tmp_path):
    dossier = tmp_path / "vue"
    dossier.mkdir()
    sortie = tmp_path / "bilan.pdf"
    rapport.construire(resultat, {"nom": "Test", "taille_cm": 180.0},
                       {"label": "Vue gauche"}, str(dossier), str(sortie))
    assert sortie.exists()
    assert sortie.stat().st_size > 1000
    assert sortie.read_bytes().startswith(b"%PDF")
    assert not any(math.isnan(v) for v in resultat["mesures"].values() if isinstance(v, float))


def test_construire_sans_mesures_ni_diagnostic(tmp_path):
    """Une analyse d'avant le contrôle qualité ne doit pas empêcher le PDF."""
    res = {"etapes": [{"nom": f"Étape {i+1}", "nom_en": f"Step {i+1}", "temps": i*0.1,
                       "duree": 0.1, "tuiles": [], "angles": {}} for i in range(8)],
           "mesures": {}, "diagnostic": {}, "images": 10, "fps": 30.0, "duree": 0.33,
           "pose_detectee": 0.8, "nettoyage": {}, "main": "droite", "calcul": {}}
    sortie = tmp_path / "bilan.pdf"
    rapport.construire(res, {"nom": "Ancienne", "taille_cm": 175.0},
                       {"label": "Vue"}, str(tmp_path), str(sortie))
    assert sortie.read_bytes().startswith(b"%PDF")
    assert os.path.getsize(sortie) > 1000
