"""Constantes et petits utilitaires partagés entre le pipeline et le bilan PDF.

Ils vivent ici pour que `rapport.py` puisse générer un PDF sans importer le
pipeline complet (OpenCV, MediaPipe, Matplotlib...).
"""
import math

ETAPES = ["Départ", "Lâcher de balle", "Chargement", "Armé", "Accélération", "Contact", "Décélération", "Finition / Réception"]
ETAPES_EN = ["Start", "Release", "Loading", "Cocking", "Acceleration", "Contact", "Deceleration", "Finish"]


def json_propre(x, profondeur=0):
    """Convertit récursivement en types JSON stricts : numpy -> Python, NaN/inf -> null.

    `json.dump` accepte NaN par défaut, ce qui produit un fichier que `JSON.parse` du
    navigateur refuse. On nettoie donc avant d'écrire (allow_nan=False en garde-fou) et
    aussi à la relecture, pour les `resultat.json` écrits par une ancienne version.
    """
    if profondeur > 50:                    # garde-fou anti-récursion (données corrompues)
        return None
    if isinstance(x, dict):
        return {str(k): json_propre(v, profondeur+1) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [json_propre(v, profondeur+1) for v in x]
    if x is None or isinstance(x, (str, bool, int)):
        return x
    if isinstance(x, float):
        return x if math.isfinite(x) else None
    # types numpy : ndarray a tolist(), les scalaires ont item()
    if hasattr(x, "tolist"):
        return json_propre(x.tolist(), profondeur+1)
    if hasattr(x, "item"):
        return json_propre(x.item(), profondeur+1)
    return x
