"""Pipeline d'analyse du service de tennis (2D, une caméra par vue).

Étapes : nettoyage vidéo -> pose (MediaPipe BlazePose) -> 8 angles -> 8 étapes du service
-> images des étapes, vidéo annotée, courbes, commentaires et repères.
Les repères (REPERES) et les règles de commentaires (commentaires) sont INDICATIFS : à valider/ajuster avec l'entraîneur.
"""
import os
import json
import time
import base64
import logging
import subprocess
import shutil
import tempfile
import threading
import urllib.request
import cv2
import numpy as np
from scipy.signal import butter, filtfilt

from constantes import ETAPES, ETAPES_EN, json_propre

# nom historique conservé : le module et les tests parlent de `_json_propre`
_json_propre = json_propre

# matplotlib et mediapipe sont importés TARDIVEMENT (dans les fonctions qui en ont besoin) :
# le module reste importable pour les tests et le serveur démarre sans charger 200 Mo de
# bibliothèques. Un seul tracé à la fois : pyplot n'est pas thread-safe.
log = logging.getLogger("spovio.pipeline")
log.setLevel(logging.INFO)
_PLOT_LOCK = threading.Lock()

# Modèle de pose : lite (rapide, imprécis), full (défaut), heavy (plus précis sur les
# membres rapides et flous, environ deux fois plus lent). SPOVIO_MODELE=heavy pour changer.
MODELE = os.environ.get("SPOVIO_MODELE", "full")
if MODELE not in ("lite", "full", "heavy"): MODELE = "full"
MODEL_URL = (f"https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
             f"pose_landmarker_{MODELE}/float16/latest/pose_landmarker_{MODELE}.task")
MODEL_PATH = os.path.join(os.path.expanduser("~"), ".cache", "tennis_ftt", f"pose_landmarker_{MODELE}.task")

# --- coût du calcul -------------------------------------------------------------
# CIBLE_FPS : cadence de la passe large (une image sur `pas`), puis pleine cadence
# autour de la frappe. Mesuré sur un service filmé à 60 i/s : descendre à 30 i/s fait
# gagner ~40 % sur la détection de pose, mais déplace l'armé de 0,5 s (le creux du
# poignet avant la frappe ne survit pas à l'interpolation). D'où 60 par défaut, qui
# n'échantillonne rien en dessous de 60 i/s ; mettre SPOVIO_CIBLE_FPS=30 pour un
# dégrossissage rapide d'une longue vidéo non coupée.
# MODE_VIDEO : suivi d'une image à l'autre par MediaPipe (au lieu d'une détection
# repartant de zéro). Passer à False pour revenir au comportement image par image.
CIBLE_FPS = float(os.environ.get("SPOVIO_CIBLE_FPS", "60"))
# MODE_VIDEO par défaut à False : mesuré sur un service, le suivi d'une image à l'autre ne
# fait gagner que ~12 % (BlazePose relance le modèle de points à chaque image de toute façon)
# et il décale les étapes 2 et 3, parce que le recadrage qu'on lui donne bouge entre deux images.
MODE_VIDEO = os.environ.get("SPOVIO_MODE_VIDEO", "0") != "0"
# passe fine (pleine cadence) autour de la frappe : de AVANT_FRAPPE secondes avant le contact
# à APRES_FRAPPE après, pour couvrir chargement -> armé -> contact -> décélération.
AVANT_FRAPPE = float(os.environ.get("SPOVIO_AVANT_FRAPPE", "0.6"))
APRES_FRAPPE = float(os.environ.get("SPOVIO_APRES_FRAPPE", "0.4"))
# HAUTEUR_MAX : au-delà, les images sont réduites avant l'analyse. Une vidéo 4K ne sert à
# rien ici (le modèle de pose travaille sur 512 px) et coûte 4 fois plus de mémoire.
HAUTEUR_MAX = max(240, int(os.environ.get("SPOVIO_HAUTEUR_MAX", "1080")))
# VIDEO_ETAPES : écrire aussi la vidéo où chaque étape est figée 3 s (second encodage,
# fichier plus lourd). SPOVIO_VIDEO_ETAPES=0 la désactive.
VIDEO_ETAPES = os.environ.get("SPOVIO_VIDEO_ETAPES", "1") != "0"

COL = [(180, 180, 180), (255, 160, 60), (60, 200, 255), (80, 220, 120), (60, 120, 255), (200, 80, 220), (0, 200, 255), (255, 255, 255)]
NOSE, LS, RS, LE, RE, LW, RW, LH, RH, LK, RK, LA, RA = 0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28
BONES = [(LS, RS), (LS, LE), (LE, LW), (RS, RE), (RE, RW), (LS, LH), (RS, RH), (LH, RH), (LH, LK), (LK, LA), (RH, RK), (RK, RA)]

ANGLES = [  # clé, libellé (comme l'exemple de bilan)
    ("coude", "Coude (bras de frappe)"), ("hanche_raq", "Hanche (côté raquette)"),
    ("epaule", "Épaule (bras / tronc)"), ("hanche_opp", "Hanche (côté opposé)"),
    ("tronc", "Tronc / verticale"), ("genou_raq", "Genou (côté raquette)"),
    ("epaules_hanches", "Épaules / hanches"), ("genou_opp", "Genou (côté opposé)"),
]

# repères par étape : {angle: (min, max)}  — INDICATIFS
REPERES = [
    {"genou_raq": (160, 170), "genou_opp": (160, 170)},
    {"genou_raq": (140, 160), "genou_opp": (140, 160)},
    {"genou_raq": (110, 150), "genou_opp": (110, 150)},
    {"coude": (90, 120)},
    {"epaule": (80, 120)},
    {"coude": (150, 180), "epaule": (95, 125), "tronc": (30, 55)},
    {"tronc": (20, 50)},
    {"genou_raq": (110, 165)},
]


# ---------------------------------------------------------------- robustesse des nombres
def _rond(v, n=0):
    """Arrondi sûr : un NaN ou un infini devient None (JSON valide, plus de round(nan))."""
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    if not np.isfinite(x):
        return None
    return round(x, n) if n else int(round(x))


def _nombre(v, gabarit="{:.0f}", unite=""):
    """Formate une valeur mesurée, ou écrit « non mesuré » : jamais « nan° »."""
    if v is None:
        return "non mesuré"
    try:
        x = float(v)
    except (TypeError, ValueError):
        return "non mesuré"
    if not np.isfinite(x):
        return "non mesuré"
    return gabarit.format(x) + unite


# ---------------------------------------------------------------- repérage des services
def lire_echantillons(path, pas_s=0.2, hauteur_max=540):
    """Une image toutes les pas_s secondes, réduite : pour balayer une longue vidéo
    sans la charger entièrement en mémoire. Retourne (images, indices, fps)."""
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    pas = max(1, int(round(pas_s*fps)))
    fr, idx, i = [], [], 0
    while True:
        if not cap.grab(): break                      # grab seul : on saute sans décoder
        if i % pas == 0:
            ok, f = cap.retrieve()
            if ok:
                if f.shape[0] > hauteur_max:
                    e = hauteur_max/f.shape[0]
                    f = cv2.resize(f, (int(round(f.shape[1]*e)), hauteur_max), interpolation=cv2.INTER_AREA)
                fr.append(f); idx.append(i)
        i += 1
    cap.release()
    if not fr: raise ValueError("Vidéo illisible ou vide")
    return fr, idx, fps


def _vignette(image, hauteur=170, qualite=72):
    """Image de l'instant repéré, en JPEG dans l'URL : c'est ce qui permet de vérifier
    d'un coup d'œil que le repérage a bien trouvé un service, et pas un geste à vide."""
    try:
        e = hauteur/max(image.shape[0], 1)
        petite = cv2.resize(image, (max(1, int(image.shape[1]*e)), hauteur), interpolation=cv2.INTER_AREA)
        ok, buf = cv2.imencode(".jpg", petite, [cv2.IMWRITE_JPEG_QUALITY, qualite])
        return ("data:image/jpeg;base64,"+base64.b64encode(buf).decode()) if ok else None
    except Exception:
        return None


def reperer_services(path, pas_s=0.2, ecart_min_s=2.5, avant=2.0, apres=2.0, seuil=0.8,
                     marge_min=0.35, progress=None):
    """Repère les services d'une vidéo qui en contient plusieurs.

    Balayage de la pose à cadence réduite, puis pics de hauteur du poignet au-dessus des
    épaules (rapportée à la longueur du tronc, donc indépendante de la distance au joueur).
    À 5 images par seconde le pic tombe en général sur le LÂCHER DE BALLE, bras tendu
    plusieurs dixièmes, et non sur le contact qui ne dure que quelques centièmes : mesuré,
    le contact suit d'environ 0,45 s et la réception d'environ 1,4 s. D'où une fenêtre
    large de part et d'autre — l'analyse de chaque service y retrouvera le contact exact.
    Retourne [{numero, debut, instant, fin, hauteur}, ...] en secondes.
    """
    fr, idx, fps = lire_echantillons(path, pas_s)
    duree = idx[-1]/fps if idx else 0.0
    fps_ech = 1.0/pas_s
    P, vus = extraire_pose(fr, fps_ech, progress)
    ep = (P[:, LS, 1]+P[:, RS, 1])/2                        # ligne des épaules
    ha = (P[:, LH, 1]+P[:, RH, 1])/2                        # ligne des hanches
    tronc = np.abs(ha-ep)
    poignet = np.fmin(P[:, LW, 1], P[:, RW, 1])             # le poignet le plus haut
    nez = P[:, NOSE, 1]
    h = (ep-poignet)/np.where(tronc > 1, tronc, np.nan)     # en longueurs de tronc
    h = np.where(np.isfinite(h), h, 0.0)

    # CRITÈRE PRINCIPAL : le poignet passe au-dessus du nez, et il y reste.
    # Deux points comparés, aucune division : ni la longueur du tronc (qui s'écrase quand
    # la pose décroche) ni l'échelle n'interviennent. Mesuré, c'est le seul critère qui
    # tranche les deux erreurs rencontrées : une image aberrante isolée sur un joueur
    # debout (1 échantillon -> refusé) et un vrai service dont la pose clignote d'une
    # image à l'autre (4 échantillons -> accepté, là où un lissage du rapport
    # poignet/tronc plafonnait à 0,73 pour un seuil de 0,80).
    au_dessus = np.isfinite(nez) & np.isfinite(poignet) & (poignet < nez)
    groupes, courant = [], []
    for i, d_ in enumerate(au_dessus):
        if d_: courant.append(i)
        elif courant and i-courant[-1] > 1: groupes.append(courant); courant = []
    if courant: groupes.append(courant)
    # Et il faut une vraie MARGE, pas un poignet qui effleure le nez : vu d'une caméra
    # basse, un simple geste du bras passe le poignet au-dessus du nez de quelques pixels.
    # Mesuré sur deux vues d'un même service : vrais services 0,70 et 1,29 longueurs de
    # tronc au-dessus du nez, faux positif 0,14. L'échelle est le tronc MÉDIAN du clip,
    # une constante robuste, et non la longueur image par image.
    tronc_ref = float(np.nanmedian(tronc[vus])) if vus.any() else 0.0
    marge = (nez-poignet)/tronc_ref if tronc_ref > 1 else np.zeros_like(nez)
    marge = np.where(np.isfinite(marge), marge, 0.0)
    groupes = [g for g in groupes
               if len(g) >= 2 and float(np.max(marge[g])) >= marge_min]

    # un seul service par groupe, à l'instant où le poignet est le plus haut
    ecart_min_ech = max(1, int(round(ecart_min_s/pas_s)))
    pics = []
    for g in groupes:
        p = int(g[int(np.argmax(h[g]))])
        if pics and p-pics[-1] < ecart_min_ech:             # deux groupes trop proches = un service
            if h[p] > h[pics[-1]]: pics[-1] = p
        else:
            pics.append(p)
    services = []
    for n, p in enumerate(pics):
        c = idx[int(p)]/fps
        services.append(dict(numero=n+1, instant=round(c, 2), hauteur=round(float(h[p]), 2),
                             marge_nez=round(float(marge[p]), 2), vignette=_vignette(fr[int(p)]),
                             debut=round(max(0.0, c-avant), 2), fin=round(min(duree, c+apres), 2)))
    for a, b in zip(services, services[1:]):                # pas de chevauchement entre deux services
        if a["fin"] > b["debut"]:
            m = round((a["instant"]+b["instant"])/2, 2)
            a["fin"], b["debut"] = m, m
    d = diagnostic(P, vus, fr[0].shape[0], bool(services))
    return dict(fps=fps, duree=round(duree, 2), images=idx[-1]+1 if idx else 0,
                pas_s=pas_s, services=services,
                # profil temporel : hauteur du poignet au-dessus des épaules en longueurs de
                # tronc. Sans échelle, donc comparable d'une caméra à l'autre (comparer_vues).
                profil=[round(float(x), 3) for x in h], **d)


def _son(path, sr=8000):
    """Piste son en mono, échantillonnée à sr. None s'il n'y en a pas."""
    p = subprocess.run([_ffmpeg(), "-v", "error", "-i", path, "-vn", "-ac", "1",
                        "-ar", str(sr), "-f", "s16le", "-"], capture_output=True)
    if p.returncode != 0 or len(p.stdout) < 2*sr: return None
    return np.frombuffer(p.stdout, np.int16).astype(np.float32)


def comparer_son(a, b, sr=8000, pas_ms=20):
    """Les deux vidéos ont-elles enregistré le MÊME MOMENT ?

    Deux caméras qui tournent en même temps captent le même son ambiant : l'enveloppe
    d'énergie des deux pistes se superpose, la corrélation présente un pic net, et la
    position de ce pic donne la synchronisation exacte. Deux moments différents — même au
    même endroit, même avec le même joueur — n'ont aucun pic franc.
    C'est le seul signal qui tranche quand chaque vidéo ne contient qu'un service : les
    durées internes d'un service ne distinguent pas deux services d'un même joueur
    (mesuré : 1,00 / 1,00 / 0,96 s entre le lâcher et le contact sur trois services).
    `nettete` = hauteur du pic rapportée au fond ; au-delà de 8, le même moment.
    """
    from scipy.signal import correlate
    x, y = _son(a, sr), _son(b, sr)
    if x is None or y is None: return None
    pas = max(1, int(sr*pas_ms/1000))
    def enveloppe(v):
        n = len(v)//pas
        if n < 10: return None
        e = np.abs(v[:n*pas]).reshape(n, pas).mean(axis=1)
        e = e-e.mean(); s = e.std()
        return e/s if s > 1e-9 else None
    ex, ey = enveloppe(x), enveloppe(y)
    if ex is None or ey is None: return None
    c = correlate(ex, ey, mode="full", method="fft")/min(len(ex), len(ey))
    i = int(np.argmax(np.abs(c))); pic = float(abs(c[i]))
    fond = float(np.median(np.abs(c)))
    # `pic` est le discriminant : mesuré 0,97 pour un même moment capté par deux micros
    # différents, 0,51 à 0,56 pour deux moments différents du même endroit. Le rapport
    # pic/fond, lui, vaut ~30 dans tous les cas : il ne distingue rien.
    verdict = "meme" if pic >= 0.80 else "doute" if pic >= 0.60 else "different"
    return dict(pic=round(pic, 3), fond=round(fond, 3), verdict=verdict,
                decalage_s=round((i-(len(ey)-1))*pas/sr, 2))


def comparer_vues(a, b, pas_s=0.2, tol_ecart=0.4, seuil_corr=0.5):
    """Les deux vidéos montrent-elles la même séquence, filmée de deux endroits ?

    Le signal fiable est la CHRONOLOGIE : deux caméras qui filment la même série voient le
    même nombre de services, séparés par les mêmes intervalles, à un décalage de démarrage
    près. Le profil du poignet, lui, se déforme d'un angle de vue à l'autre : mesuré, il
    corrèle à 0,60 entre deux vraies vues d'un même service mais à 0,92 entre deux
    enregistrements sans rapport, parce que glisser un clip court le long d'un clip long
    finit toujours par trouver une fenêtre qui colle. Il ne sert donc que de recoupement,
    sur un recouvrement quasi complet et un décalage borné.
    Les métadonnées de date ne servent à rien : WhatsApp les efface.
    """
    ra, rb = reperer_services(a, pas_s), reperer_services(b, pas_s)
    son = comparer_son(a, b)
    ta = np.array([s["instant"] for s in ra["services"]])
    tb = np.array([s["instant"] for s in rb["services"]])
    eca = [round(float(x), 2) for x in np.diff(ta)]
    ecb = [round(float(x), 2) for x in np.diff(tb)]
    dmin, dmax = min(ra["duree"], rb["duree"]), max(ra["duree"], rb["duree"])

    # --- corrélation du profil, à décalage borné et recouvrement quasi complet
    x, y = np.array(ra["profil"]), np.array(rb["profil"])
    mini = max(5, int(0.85*min(len(x), len(y))))
    marge = int(abs(len(x)-len(y))) + int(round(3.0/pas_s))     # ±3 s au-delà de l'écart de durée
    corr, dec = -1.0, 0
    for d in range(-marge, marge+1):
        i0, i1 = max(0, d), min(len(x), len(y)+d)
        if i1-i0 < mini: continue
        u, v = x[i0:i1], y[i0-d:i1-d]
        if u.std() < 1e-6 or v.std() < 1e-6: continue
        c = float(np.corrcoef(u, v)[0, 1])
        if np.isfinite(c) and c > corr: corr, dec = c, d

    raisons = []
    # Le SON d'abord : c'est le seul signal d'image ou de son qui prouve que les deux
    # caméras tournaient au même instant. Il est absent des exports d'un logiciel
    # d'analyse (piste AAC présente mais silencieuse : RMS nul, mesuré).
    if son and son["verdict"] == "meme":
        verdict = "meme"
        raisons.append(f"le son des deux vidéos se superpose (pic {son['pic']}, décalage "
                       f"{son['decalage_s']} s) : les deux caméras tournaient au même moment")
    elif son and son["verdict"] == "different":
        verdict = "different"
        raisons.append(f"le son ne se superpose pas (pic {son['pic']}, il en faut 0,80) : "
                       "ces deux vidéos n'ont pas été filmées au même moment")
    elif not ra["services"] or not rb["services"]:
        verdict = "indecidable"
        raisons.append("aucun service repéré sur l'une des deux vidéos"
                       + (f" et son peu concluant (pic {son['pic']})" if son else " et aucune piste son"))
    elif len(ta) != len(tb):
        verdict = "different"; raisons.append(f"{len(ta)} service(s) d'un côté, {len(tb)} de l'autre")
    elif dmin/dmax < 0.5:
        verdict = "different"; raisons.append(f"durées très différentes ({dmin} s et {dmax} s)")
    elif len(ta) >= 2:
        if max(abs(p-q) for p, q in zip(eca, ecb)) <= tol_ecart:
            verdict = "meme"; raisons.append(f"mêmes intervalles entre services ({eca} et {ecb})")
        else:
            verdict = "different"; raisons.append(f"intervalles différents ({eca} contre {ecb})")
    else:   # un seul service de chaque côté, et le son n'a pas tranché
        verdict = "doute"
        raisons.append("un seul service de chaque côté et son peu concluant : la chronologie ne "
                       f"peut rien prouver ici (profils à {corr:.2f}, deux services d'un même "
                       "joueur ont le même profil). À vérifier à l'œil")
    decalage = round(float(np.mean(tb-ta)), 2) if len(ta) == len(tb) and len(ta) else round(dec*pas_s, 2)
    if son and son["verdict"] == "meme": decalage = son["decalage_s"]   # le son est plus précis
    return dict(verdict=verdict, raison=" ; ".join(raisons), correlation=round(corr, 3),
                son=son, decalage_s=decalage, services_a=len(ta), services_b=len(tb),
                instants_a=[round(float(v), 2) for v in ta], instants_b=[round(float(v), 2) for v in tb],
                ecarts_a=eca, ecarts_b=ecb, duree_a=ra["duree"], duree_b=rb["duree"],
                alerte_a=ra.get("alerte"), alerte_b=rb.get("alerte"),
                probleme_a=ra.get("probleme"), probleme_b=rb.get("probleme"))


SEUIL_BRAS = 0.22      # au-delà, la longueur du bras varie trop : ses angles ne valent rien

# Quel angle dépend de quel bras. Les autres (tronc, genoux, hanche opposée) ne dépendent
# que du buste et des jambes, bien suivis même quand les bras sont perdus.
ANGLES_PAR_BRAS = {"frappeur": ("coude", "epaule"), "lanceur": ("coude_lanceur",)}


def angles_douteux(diag):
    """Les clés d'angles à ne pas croire, d'après l'instabilité mesurée de chaque bras."""
    douteux = set()
    if not diag: return douteux
    if diag.get("bras_instable", 0) > SEUIL_BRAS: douteux |= set(ANGLES_PAR_BRAS["frappeur"])
    if diag.get("bras_lanceur_instable", 0) > SEUIL_BRAS: douteux |= set(ANGLES_PAR_BRAS["lanceur"])
    return douteux


# Pas de comparaison des couleurs du maillot ici : essayée et MESURÉE À L'ENVERS sur des
# exports à deux caméras (deux vues d'une même joueuse : 0,00 et 0,10 de ressemblance ;
# deux joueuses différentes filmées par la MÊME caméra : 0,89 et 0,68). L'histogramme décrit
# l'objectif, la lumière et le fond, pas la personne — et le torse ne fait que ~500 pixels.


def diagnostic(P, vus, hauteur_image, service_trouve):
    """La vidéo est-elle exploitable ? Mesuré sur le balayage, avant toute analyse.

    `probleme` : message bloquant (rien d'utile à mesurer sur cette vidéo).
    `alerte`   : la vidéo passe, mais le résultat est à prendre avec des pincettes.
    """
    IDX = [NOSE, LS, RS, LH, RH, LK, RK, LA, RA]
    hauteurs, visibles = [], []
    for i in np.where(vus)[0]:
        row = P[i]
        if not np.isfinite(row[0, 0]): continue
        v = row[IDX, 2] > 0.4
        if v.sum() >= 7:
            ys = row[IDX, 1][v]; hauteurs.append(float(ys.max()-ys.min()))
        visibles.append(float(np.nanmean(row[IDX, 2])))
    taux = float(np.isfinite(P[vus, 0, 0]).mean()) if vus.any() else 0.0
    part = (float(np.median(hauteurs))/hauteur_image) if hauteurs else 0.0
    vu = float(np.median(visibles)) if visibles else 0.0

    # Stabilité de chaque bras. Épaule->coude->poignet garde une longueur à peu près
    # constante sur une vraie détection ; quand le modèle perd le bras, elle s'effondre.
    # La visibilité annoncée par le modèle, elle, reste haute : elle ne voit pas l'erreur.
    stab = {"frappeur": 0.0, "lanceur": 0.0}
    ok = np.where(vus)[0]
    ok = ok[np.isfinite(P[ok, 0, 0])] if len(ok) else ok
    if len(ok) >= 5:
        droit = np.nanmin(P[ok, RW, 1]) <= np.nanmin(P[ok, LW, 1])     # le bras qui monte le plus haut frappe
        tronc = np.abs((P[ok][:, LH, 1]+P[ok][:, RH, 1])/2-(P[ok][:, LS, 1]+P[ok][:, RS, 1])/2)
        for role, (S, E, W) in (("frappeur", (RS, RE, RW) if droit else (LS, LE, LW)),
                                ("lanceur", (LS, LE, LW) if droit else (RS, RE, RW))):
            seg = (np.linalg.norm(P[ok][:, S, :2]-P[ok][:, E, :2], axis=1)
                   + np.linalg.norm(P[ok][:, E, :2]-P[ok][:, W, :2], axis=1))
            rel = seg/np.maximum(tronc, 1.0)
            med = float(np.nanmedian(rel))
            if med > 0: stab[role] = float(np.nanstd(rel))/med

    d = dict(joueur_suivi=round(taux, 2), part_hauteur=round(part, 3), visibilite=round(vu, 2),
             bras_instable=round(stab["frappeur"], 3), bras_lanceur_instable=round(stab["lanceur"], 3),
             seuil_bras=SEUIL_BRAS, probleme=None, alerte=None)
    d["angles_douteux"] = sorted(angles_douteux(d))
    if taux < 0.5:
        d["probleme"] = ("Aucun joueur n'est suivi dans cette vidéo : posture trouvée sur "
                         f"{taux*100:.0f} % des images seulement. Filme un joueur entier, de face ou de côté.")
    elif part < 0.12:
        d["probleme"] = (f"Le joueur est trop petit dans l'image ({part*100:.0f} % de la hauteur) : "
                         "les angles seraient du bruit. Rapproche-toi, ou cadre plus serré.")
    elif not service_trouve:
        d["alerte"] = ("Aucun service repéré : le poignet ne passe jamais nettement au-dessus des épaules. "
                       "Vérifie que la vidéo contient bien un service entier.")
    elif d["angles_douteux"]:
        quoi = ("Le bras frappeur" if stab["frappeur"] > SEUIL_BRAS else "Le bras lanceur")
        pire = max(stab["frappeur"], stab["lanceur"])
        d["alerte"] = (f"{quoi} est mal suivi (longueur du bras instable à {pire*100:.0f} %, "
                       f"au-delà des {SEUIL_BRAS*100:.0f} % acceptables) : les angles qui en dépendent sont "
                       "barrés plus bas. Filme le joueur plus près, ou de côté plutôt que de dos.")
    elif vu < 0.6:
        d["alerte"] = (f"Le joueur est mal vu (visibilité {vu:.2f}) : angles à prendre avec prudence, "
                       "surtout sur les bras.")
    elif part < 0.25:
        d["alerte"] = (f"Le joueur n'occupe que {part*100:.0f} % de la hauteur de l'image : "
                       "les angles des bras seront imprécis.")
    return d


# ---------------------------------------------------------------- étape 1 : vidéo
def lire_video(path, debut=None, fin=None):
    """Images de la vidéo, limitées à [debut, fin] quand c'est demandé : une vidéo de
    plusieurs minutes dont on ne garde que 4 s n'a pas à passer entièrement en mémoire."""
    cap = cv2.VideoCapture(path); fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    i0 = 0 if debut is None else max(0, int(round(debut*fps)))
    i1 = None if fin is None else max(i0+1, int(round(fin*fps)))
    fr = []; i = 0
    while i1 is None or i <= i1:
        if i < i0:
            if not cap.grab(): break                 # grab seul : on saute sans décoder
            i += 1; continue
        ok, f = cap.read()
        if not ok: break
        fr.append(f); i += 1
    cap.release()
    if not fr: raise ValueError("Vidéo illisible ou vide (ou coupe hors de la vidéo)")
    return fr, fps


def _couture_double(img):
    """Cette image est-elle faite de deux caméras accolées ? Retourne (double, couture).

    Une vidéo vraiment côte à côte présente une COUTURE : deux images qui se touchent
    créent une discontinuité nette au milieu. Mesuré : 20 fois le contraste courant sur
    une vraie double, 0,7 et 1,3 fois sur une seule caméra. La corrélation des moitiés,
    elle, ne distingue rien : s'y fier coupait en deux toute vidéo 16:9.
    """
    h, w = img.shape[:2]
    if w <= 3:
        return (w > 2.2*h), 0.0
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(float)
    dcol = np.abs(np.diff(g, axis=1)).mean(axis=0)
    couture = float(dcol[w//2-1])/max(float(np.median(dcol)), 1e-6)
    # format très large = deux vues 16:9 accolées ; sinon c'est la couture qui tranche
    # (cas de deux vues portrait accolées, qui donnent un 16:9 trompeur).
    return (w > 2.2*h) or (w > 1.3*h and couture > 4.0), couture


def nettoyer(fr, fps, vue="auto", garder_temps=True, marge_s=0.5, debut=None, fin=None):
    """Retire les bandes noires, choisit une vue si la vidéo est en double, coupe avant/après le service.

    debut / fin (secondes) : coupe demandée par l'utilisateur. Dès que l'une des deux est
    donnée, elle remplace la détection automatique.
    """
    mx = np.max(np.stack([f[::4, ::4].max(axis=2) for f in fr[::5]]), axis=0)
    ys, xs = np.where(mx > 10)
    H, W = fr[0].shape[:2]
    if len(ys):
        y0, y1, x0, x1 = ys.min()*4, min((ys.max()+1)*4, H), xs.min()*4, min((xs.max()+1)*4, W)
    else:
        y0, y1, x0, x1 = 0, H, 0, W
    C = [f[y0:y1, x0:x1] for f in fr]
    h, w = C[0].shape[:2]; mid = len(C)//2
    infos = {"bandes_noires": f"{W}x{H} -> {x1-x0}x{y1-y0}"}
    if vue == "auto":
        a = cv2.cvtColor(C[mid][:, :w//2], cv2.COLOR_BGR2GRAY).astype(float)
        b = cv2.cvtColor(C[mid][:, w//2:w//2*2], cv2.COLOR_BGR2GRAY).astype(float)
        corr = np.corrcoef(a.ravel(), b.ravel())[0, 1] if a.std() > 0 and b.std() > 0 else 0
        double, couture = _couture_double(C[mid])
        vue = "gauche" if double else "entiere"
        infos["couture"] = round(couture, 1); infos["correlation_moities"] = round(float(corr), 3)
    if vue == "gauche": C = [f[:, :w//2] for f in C]
    elif vue == "droite": C = [f[:, w//2:] for f in C]
    infos["vue"] = vue
    # réduction : le modèle de pose travaille de toute façon sur 512 px, et une vidéo 4K
    # quadruple la mémoire et le temps d'encodage pour aucune précision gagnée.
    hh, ww = C[0].shape[:2]
    if hh > HAUTEUR_MAX:
        e = HAUTEUR_MAX/hh
        nw = max(2, int(round(ww*e/2))*2)          # largeur paire : yuv420p l'exige
        C = [cv2.resize(f, (nw, HAUTEUR_MAX), interpolation=cv2.INTER_AREA) for f in C]
        infos["reduction"] = f"{ww}x{hh} -> {nw}x{HAUTEUR_MAX}"
    t0, t1 = 0, len(C)-1
    if debut is not None or fin is not None:
        # la coupe demandée a déjà été appliquée par lire_video : on la décrit, sans recouper
        if len(C) < 3: raise ValueError("Partie choisie trop courte : garde au moins une demi-seconde de vidéo")
        d = debut or 0.0
        infos["temps"] = f"coupe demandée {d:.2f}-{d+len(C)/fps:.2f} s ({len(C)/fps:.1f} s, {len(C)} images)"
        return C, infos
    if garder_temps and len(C) > 10:
        g = [cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (5, 5), 0).astype(np.int16) for f in C]
        mv = np.array([0]+[np.mean(np.abs(g[i]-g[i-1]) > 12) for i in range(1, len(g))])
        mv = np.convolve(mv, np.ones(5)/5, "same")
        act = np.where(mv > 0.25*mv.max())[0]
        if len(act):
            m = int(marge_s*fps); t0, t1 = max(0, act[0]-m), min(len(C)-1, act[-1]+m)
    infos["temps"] = f"images {t0}-{t1} ({(t1-t0+1)/fps:.1f} s sur {len(C)/fps:.1f} s)"
    return C[t0:t1+1], infos


def est_double(path):
    """True si la vidéo contient 2 caméras côte à côte (après retrait des bandes noires).

    Utilise exactement la même règle que `nettoyer` : sinon le serveur séparait une vidéo
    que l'analyse refusait ensuite de couper (ou l'inverse).
    """
    cap = cv2.VideoCapture(path); n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0); fr = []
    for k in range(8):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(n*k/8)); ok, f = cap.read()
        if ok: fr.append(f)
    cap.release()
    if not fr: return False
    mx = np.max(np.stack([f[::4, ::4].max(axis=2) for f in fr]), axis=0); ys, xs = np.where(mx > 10)
    if not len(ys): return False
    H, W = fr[0].shape[:2]
    y0, y1 = ys.min()*4, min((ys.max()+1)*4, H)
    x0, x1 = xs.min()*4, min((xs.max()+1)*4, W)
    if y1-y0 < 8 or x1-x0 < 8: return False
    return _couture_double(fr[len(fr)//2][y0:y1, x0:x1])[0]


# ---------------------------------------------------------------- étape 2 : pose
def _recadrer(f, cx, cy, s, taille, interp=cv2.INTER_CUBIC):
    """Fenêtre carrée de côté s centrée sur (cx, cy), redimensionnée en taille x taille.

    Seule la partie utile est recopiée, et les bords qui sortent de l'image sont prolongés.
    Pader l'image entière de s pixels sur les quatre côtés — ce que faisait la version
    précédente — coûtait 19 Mo de recopie par image sur une vidéo 576x1024, soit
    l'essentiel du temps de la détection de pose.
    Retourne (image, x0, y0, S), ou None si la fenêtre tombe hors de l'image.
    """
    x0 = int(round(cx-s/2)); y0 = int(round(cy-s/2)); S = int(round(s))
    if S < 2: return None
    H, W = f.shape[:2]
    a0, b0, a1, b1 = max(0, x0), max(0, y0), min(W, x0+S), min(H, y0+S)
    if a1 <= a0 or b1 <= b0: return None
    vue = f[b0:b1, a0:a1]
    g, d, h, b = a0-x0, (x0+S)-a1, b0-y0, (y0+S)-b1
    if g or d or h or b: vue = cv2.copyMakeBorder(vue, h, b, g, d, cv2.BORDER_REPLICATE)
    return cv2.resize(vue, (taille, taille), interpolation=interp), x0, y0, S



_MODELE_LOCK = threading.Lock()


def _telecharger_modele():
    """Télécharge le modèle une seule fois, atomiquement.

    Deux analyses lancées ensemble ne doivent pas écrire le même fichier en même temps
    (fichier à moitié écrit = modèle illisible jusqu'à suppression manuelle).
    """
    if os.path.exists(MODEL_PATH):
        return
    with _MODELE_LOCK:
        if os.path.exists(MODEL_PATH):
            return
        dossier = os.path.dirname(MODEL_PATH)
        os.makedirs(dossier, exist_ok=True)
        fd, tmp = tempfile.mkstemp(suffix=".task", dir=dossier)
        os.close(fd)
        try:
            urllib.request.urlretrieve(MODEL_URL, tmp)
            os.replace(tmp, MODEL_PATH)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)


class _Pose:
    """MediaPipe BlazePose sur un recadrage zoomé autour du joueur.

    Deux modes, choisis par l'appelant à chaque image :
      suivi=True  -> mode VIDEO : MediaPipe repart du joueur trouvé à l'image précédente
                     (moins de détections complètes, points plus stables dans le temps).
      suivi=False -> mode IMAGE : détection complète, pour les essais de rattrapage
                     (plusieurs échelles testées) qui ne doivent pas polluer le suivi.
    """
    def __init__(self):
        self.legacy = False; self.pv = None; self.p = None; self.horloge = 0
        import mediapipe as mp                      # import tardif : lourd, facultatif en test
        self.mp = mp
        try:
            from mediapipe.tasks import python as mpt
            from mediapipe.tasks.python import vision
            _telecharger_modele()
            def options(mode, **kw):
                return vision.PoseLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=MODEL_PATH),
                                                    running_mode=mode, num_poses=1, min_pose_detection_confidence=0.3, **kw)
            self.p = vision.PoseLandmarker.create_from_options(options(vision.RunningMode.IMAGE))
            if MODE_VIDEO:
                self.pv = vision.PoseLandmarker.create_from_options(
                    options(vision.RunningMode.VIDEO, min_tracking_confidence=0.3))
        except Exception:
            if not (hasattr(mp, "solutions") and hasattr(mp.solutions, "pose")): raise
            self.legacy = True
            self.p = mp.solutions.pose.Pose(static_image_mode=True, model_complexity=1, min_detection_confidence=0.3)
    def __call__(self, rgb, suivi=False):
        if self.legacy:
            r = self.p.process(rgb)
            L = r.pose_landmarks.landmark if r.pose_landmarks else None
        else:
            mp = self.mp
            img = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
            if suivi and self.pv is not None:
                self.horloge += 33          # horodatage toujours croissant : le suivi l'exige
                r = self.pv.detect_for_video(img, self.horloge)
            else:
                r = self.p.detect(img)
            L = r.pose_landmarks[0] if r.pose_landmarks else None
        return None if L is None else np.array([(l.x, l.y, l.z, l.visibility) for l in L], np.float32)
    def close(self):
        """Libère le modèle natif : sans ça, chaque analyse laisse sa mémoire occupée."""
        for obj in (self.pv, self.p):
            try:
                if obj is not None: obj.close()
            except Exception:
                pass
        self.p = self.pv = None


def extraire_pose(C, fps, progress=None, pas=1):
    """Repère le joueur par le mouvement, zoome sur lui, puis détecte la pose.

    pas > 1 : passe large une image sur `pas`, puis pleine cadence autour de la frappe.
    Retourne (P, vus) : P (N,33,3) en pixels, NaN hors des images analysées ;
    vus = masque booléen des images réellement analysées.
    """
    pose = _Pose()                     # lève si MediaPipe manque : l'erreur est explicite
    try:
        return _extraire_pose(pose, C, fps, progress, pas)
    finally:
        pose.close()


def _extraire_pose(pose, C, fps, progress=None, pas=1):
    N = len(C); VH, VW = C[0].shape[:2]; sc = VH/540.0
    k17 = np.ones((max(3, int(17*sc)),)*2, np.uint8); k3 = np.ones((3, 3), np.uint8)
    amin = 40*sc*sc*0.25

    # images en gris gardées sur une fenêtre glissante, au lieu de toute la vidéo en mémoire
    gris_cache = {}
    def gris(i):
        g = gris_cache.get(i)
        if g is None:
            g = cv2.GaussianBlur(cv2.cvtColor(C[i], cv2.COLOR_BGR2GRAY), (5, 5), 0).astype(np.int16)
            gris_cache[i] = g
            if len(gris_cache) > 80:
                for k in [k for k in gris_cache if abs(k-i) > 40]: gris_cache.pop(k, None)
        return g

    # Écart laissé à ±2 images : mesuré, l'élargir à ±4 à 60 i/s trouve surtout
    # des mouvements parasites (panneaux, incrustations) et gaspille des appels au modèle.
    def motion_mask(i):
        a = gris(max(0, i-2)); b = gris(min(N-1, i+2)); c = gris(i)
        m = (np.maximum(np.abs(c-a), np.abs(c-b)) > 14).astype(np.uint8)
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, k17); return cv2.morphologyEx(m, cv2.MORPH_OPEN, k3)

    blob_cache = {}
    foyer = {"x": None, "tol": 1e9}   # bande horizontale imposée (re-sélection du serveur)
    def taches(i):
        """Toutes les taches de mouvement de l'image i : (aire, centre, haut_y, hauteur)."""
        n, lab, st, cen = cv2.connectedComponentsWithStats(motion_mask(i)); out = []
        for j in range(1, n):
            x, y, w, h, ar = st[j]
            if ar < amin or h < 8*sc or h > 0.7*VH: continue
            if h < 1.2*w: continue        # un joueur debout est plus haut que large :
                                          # écarte les incrustations et panneaux qui clignotent
            out.append((int(ar), cen[j], int(y), int(h)))
        return out
    def blob(i):
        """Plus grosse tache de mouvement (centre, hauteur) : calculée seulement si le suivi est perdu.
        Si un foyer est imposé, on ignore les taches hors de la bande (évite de re-verrouiller
        un spectateur immobile proche de la caméra au lieu du serveur réel)."""
        cle = (i, foyer["x"])
        if cle not in blob_cache:
            best = None
            for ar, cen, y, h in taches(i):
                if foyer["x"] is not None and abs(cen[0]-foyer["x"]) > foyer["tol"]: continue
                if best is None or ar > best[0]: best = (ar, cen, h)
            blob_cache[cle] = (best[1], best[2]) if best else None
        return blob_cache[cle]

    compte = {"appels": 0, "modele": 0.0, "suivi_ok": 0, "suivi_refuse": 0, "suivi_vide": 0, "sans_cadre": 0,
              "blob_ok": 0, "blob_rate": 0, "sans_blob": 0, "perdu": 0, "trop_peu_vus": 0}
    def run(f, cx, cy, s, suivi=False):
        cadrage = _recadrer(f, cx, cy, s, 512)
        if cadrage is None: return None
        crop, x0, y0, S = cadrage
        t = time.perf_counter()
        r = pose(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB), suivi)
        compte["modele"] += time.perf_counter()-t; compte["appels"] += 1
        if r is None: return None
        a = r.copy(); a[:, 0] = x0+a[:, 0]*S; a[:, 1] = y0+a[:, 1]*S; return a
    def good(a, s):
        v = a[:, 3] > 0.5
        if v.sum() < 15: return False
        h = a[v, 1].max()-a[v, 1].min(); return 0.2*s < h < 1.0*s

    def cadre(xs, ys, box=None):
        """Zone de recherche pour l'image suivante, lissée avec la précédente."""
        cx, cy = (xs.min()+xs.max())/2, (ys.min()+ys.max())/2
        s = float(np.clip(max(xs.max()-xs.min(), ys.max()-ys.min())*2.4, 80*sc, 460*sc))
        if box is not None: cx = .6*cx+.4*box[0]; cy = .6*cy+.4*box[1]; s = .6*s+.4*box[2]
        return (cx, cy, s)

    P = np.full((N, 33, 3), np.nan); vus = np.zeros(N, bool)
    perte = [0]; tolerance = max(3, int(round(0.4*fps)))      # zone gardée 0,4 s après un échec

    def traiter(i, box):
        """Analyse l'image i. Retourne la zone de recherche pour la suivante (None si perdu)."""
        res = None
        if box is not None:
            r = run(C[i], *box, suivi=True)
            if r is not None and good(r, box[2]): res = r; compte["suivi_ok"] += 1
            elif r is None: compte["suivi_vide"] += 1
            else: compte["suivi_refuse"] += 1
        else:
            compte["sans_cadre"] += 1
        if res is None:
            b = blob(i)
            if b is None: compte["sans_blob"] += 1
            else:
                (bx, by), bh = b
                for s in (max(90*sc, bh*2.6), max(140*sc, bh*3.6), max(220*sc, bh*5)):
                    r = run(C[i], bx, by, s)
                    if r is not None and good(r, s): res = r; compte["blob_ok"] += 1; break
                else:
                    compte["blob_rate"] += 1
        vus[i] = True
        if res is None:
            # le joueur ne se téléporte pas : on garde la dernière zone connue un court
            # instant plutôt que de tout reprendre par la détection de mouvement
            compte["perdu"] += 1; perte[0] += 1
            return box if perte[0] <= tolerance else None
        perte[0] = 0
        v = res[:, 3] > 0.4
        if v.sum() < 2: compte["trop_peu_vus"] += 1; return box
        P[i] = res[:, [0, 1, 3]]
        return cadre(res[v, 0], res[v, 1], box)

    def cadre_connu(i):
        """Zone de recherche déduite d'un squelette déjà trouvé (reprise du suivi)."""
        row = P[i]
        if not np.isfinite(row[0, 0]): return None
        v = row[:, 2] > 0.4
        return cadre(row[v, 0], row[v, 1]) if v.sum() >= 8 else None

    plan = list(range(0, N, max(1, pas)))
    if plan[-1] != N-1: plan.append(N-1)
    fenetre = int((AVANT_FRAPPE+APRES_FRAPPE)*fps) if pas > 1 else 0
    total = len(plan) + fenetre*(pas-1)//max(1, pas)       # + les images ajoutées par la passe fine
    def balayer(box0):
        b = box0; perte[0] = 0
        for i in plan:
            b = traiter(i, b)
    fait = 0
    balayer(None); fait += len(plan)
    if progress: progress(min(1.0, fait/total))

    # --- re-sélection du serveur -------------------------------------------------
    # Le suivi se verrouille dès la 1re image sur la plus grosse tache en mouvement.
    # Quand un passant immobile est au premier plan (près de la caméra) et le serveur
    # réel est loin et petit, c'est le passant qui est suivi : il ne sert jamais, donc
    # aucun service n'est trouvé. On ne corrige QUE ce cas — si le sujet suivi a déjà
    # servi, rien ne change (vrai pour les vidéos filmées correctement).
    def a_servi(Pw):
        idx = np.where(np.isfinite(Pw[:, 0, 0]))[0]
        if len(idx) < 3: return None
        nez = Pw[idx, NOSE, 1]; poi = np.fmin(Pw[idx, LW, 1], Pw[idx, RW, 1])
        ep = (Pw[idx, LS, 1]+Pw[idx, RS, 1])/2; ha = (Pw[idx, LH, 1]+Pw[idx, RH, 1])/2
        tr = np.abs(ha-ep); marge = (nez-poi)/np.where(tr > 1, tr, np.nan)
        return int(np.nansum(marge > 0.05))      # nb d'images où le poignet dépasse le nez
    servi = a_servi(P)
    if servi is not None and servi < 2 and vus.sum() >= 5:
        # x médian du sujet suivi, pour chercher un AUTRE serveur ailleurs dans l'image
        idx = np.where(np.isfinite(P[:, 0, 0]))[0]
        sx = float(np.nanmedian(P[idx][:, [NOSE, LS, RS], 0])) if len(idx) else None
        # meilleure tache « qui se lève » loin du sujet actuel : top le plus haut atteint
        cand = None
        for i in plan:
            for ar, cen, y, h in taches(i):
                if sx is not None and abs(cen[0]-sx) < 0.18*VW: continue   # c'est le sujet suivi
                if cand is None or y < cand[2]: cand = (ar, cen, y, h, i)
        if cand is not None:
            _, cen, _, h, i0 = cand
            Pold, vold, servold = P.copy(), vus.copy(), servi
            P[:] = np.nan; vus[:] = False; blob_cache.clear()
            foyer["x"] = float(cen[0]); foyer["tol"] = 0.22*VW
            balayer((float(cen[0]), float(cen[1]), max(120*sc, h*2.6)))
            foyer["x"] = None; foyer["tol"] = 1e9; blob_cache.clear()
            # on ne garde le nouveau sujet que s'il sert vraiment mieux que l'ancien
            if (a_servi(P) or 0) <= servold:
                P[:], vus[:] = Pold, vold
        fait += len(plan)
        if progress: progress(min(1.0, fait/total))

    # passe fine : pleine cadence du chargement à la décélération (fenêtre autour du
    # poignet le plus haut = le contact). C'est là que se jouent les étapes 3 à 7,
    # le point de contact et la vitesse de pointe.
    if pas > 1 and vus.any():
        wy = np.fmin(P[:, LW, 1], P[:, RW, 1])
        wy = np.where(np.isfinite(wy), wy, np.inf)
        if np.isfinite(wy).any():
            c = int(np.argmin(wy))
            a, b = max(0, c-int(AVANT_FRAPPE*fps)), min(N-1, c+int(APRES_FRAPPE*fps))
            box = None
            for i in range(a, b+1):
                if vus[i]:
                    box = cadre_connu(i) or box
                    continue
                box = traiter(i, box); fait += 1
                if progress and fait % 5 == 0: progress(min(1.0, fait/total))
    # --- contrôle de cohérence : un squelette « écrasé » ou trop grand est refusé puis re-détecté près de ses voisins
    IDX = [NOSE, LS, RS, LH, RH, LK, RK, LA, RA]
    def ext(row):
        v = row[IDX, 2] > 0.4
        if v.sum() < 7: return None
        ys = row[IDX, 1][v]; return float(ys.max()-ys.min())
    analysees = np.where(vus)[0]
    exts = [ext(P[i]) if np.isfinite(P[i, 0, 0]) and np.nanmean(P[i, IDX, 2]) > 0.7 else None for i in analysees]
    exts = [e for e in exts if e]
    if len(exts) >= 5:
        ref = float(np.median(exts))
        plausible = lambda row: (ext(row) is not None) and 0.65*ref < ext(row) < 1.5*ref
        valid = np.zeros(N, bool)
        for i in analysees: valid[i] = np.isfinite(P[i, 0, 0]) and plausible(P[i])
        for i in analysees:                       # seules les images analysées sont reprises
            if valid[i] or not valid.any(): continue
            P[i] = np.nan
            j = int(np.argmin(np.where(valid, np.abs(np.arange(N)-i), 10**9)))
            v = P[j, IDX, 2] > 0.4; cx = float(np.mean(P[j, IDX, 0][v])); cy = float(np.mean(P[j, IDX, 1][v]))
            for s in (ref*2.4, ref*3.2, ref*1.9):
                r = run(C[i], cx, cy, s)
                if r is not None:
                    row = r[:, [0, 1, 3]]
                    if plausible(row): P[i] = row; valid[i] = True; break
    # Un appel de modèle par image = le suivi fonctionne. Beaucoup plus : le joueur n'est pas
    # trouvé par le mouvement (incrustations, joueur immobile) et la passe de cohérence rattrape.
    detail = ", ".join(f"{k.replace('_', ' ')} {v}" for k, v in compte.items()
                       if k not in ("appels", "modele") and v)
    log.info("pose : %s appels pour %s images, %.1f s (%.0f ms/appel) | %s",
             compte["appels"], int(vus.sum()), compte["modele"],
             compte["modele"]/max(1, compte["appels"])*1000, detail)
    return P, vus


# ---------------------------------------------------------------- étape 3 : angles
def _fill(x):
    """Comble les trous d'un signal par interpolation (valeur unique -> constante)."""
    x = np.asarray(x, float).copy(); idx = np.arange(len(x)); ok = np.isfinite(x)
    if ok.sum() == 0:
        return x
    if ok.sum() == 1:
        x[:] = x[ok][0]
        return x
    return np.interp(idx, idx[ok], x[ok])


def metriques(P, fps, taille_m=None):
    n_vus = int(np.isfinite(P[:, 0, 0]).sum())
    if n_vus < 5:
        raise ValueError(f"Joueur non détecté (pose trouvée sur {n_vus} image(s), il en faut 5)")
    couverture = n_vus/max(1, len(P))

    def lp(x, fc=8):
        # filtfilt casse si la cadence est trop basse pour la coupure (fps <= 2*fc) :
        # mieux vaut un signal non filtré qu'une exception au milieu de l'analyse.
        if len(x) < 15 or fps <= 2.4*fc:
            return x
        b, a = butter(2, fc/(fps/2)); return filtfilt(b, a, x)
    XY = np.stack([[lp(_fill(P[:, j, k])) for k in (0, 1)] for j in range(33)]).transpose(2, 0, 1)
    # un point jamais vu (ok.sum() == 0) laisse une colonne de NaN : on le ramène sur l'axe
    # des hanches pour que tous les calculs d'angles restent finis.
    for j in range(33):
        for k in (0, 1):
            col = XY[:, j, k]
            if np.isfinite(col).all():
                continue
            repli = np.nanmean(XY[:, [LH, RH], k], axis=1)
            col[:] = np.where(np.isfinite(col), col, repli)
            if not np.isfinite(col).all():
                col[:] = 0.0
    def angle(a, b, c):
        u, v = XY[:, a]-XY[:, b], XY[:, c]-XY[:, b]
        return np.degrees(np.arccos(np.clip((u*v).sum(1)/(np.linalg.norm(u, axis=1)*np.linalg.norm(v, axis=1)+1e-9), -1, 1)))
    omega = lambda th: np.gradient(np.unwrap(np.radians(th)), 1/fps)*180/np.pi
    hit = RW if XY[:, RW, 1].min() < XY[:, LW, 1].min() else LW
    if hit == RW: Sh, Eh, Wh, Hh, Kh, Ah, So, Eo, Wo, Ho, Ko, Ao = RS, RE, RW, RH, RK, RA, LS, LE, LW, LH, LK, LA
    else:         Sh, Eh, Wh, Hh, Kh, Ah, So, Eo, Wo, Ho, Ko, Ao = LS, LE, LW, LH, LK, LA, RS, RE, RW, RH, RK, RA
    v = (XY[:, LS]+XY[:, RS])/2-(XY[:, LH]+XY[:, RH])/2
    u1, u2 = XY[:, RS]-XY[:, LS], XY[:, RH]-XY[:, LH]
    cs = np.abs((u1*u2).sum(1))/(np.linalg.norm(u1, axis=1)*np.linalg.norm(u2, axis=1)+1e-9)
    # inclinaison de la ligne des épaules par rapport à l'horizontale : paramètre de
    # référence ATP (35 ± 8° à l'armé), distinct de la séparation épaules / hanches
    dep_ep = XY[:, RS]-XY[:, LS]
    ang = dict(coude=angle(Sh, Eh, Wh), epaule=angle(Hh, Sh, Eh), tronc=np.abs(np.degrees(np.arctan2(v[:, 0], -v[:, 1]))),
               epaules_hanches=np.degrees(np.arccos(np.clip(cs, 0, 1))), hanche_raq=angle(Sh, Hh, Kh), hanche_opp=angle(So, Ho, Ko),
               genou_raq=angle(Hh, Kh, Ah), genou_opp=angle(Ho, Ko, Ao), coude_lanceur=angle(So, Eo, Wo),
               epaules_horizon=np.abs(np.degrees(np.arctan2(dep_ep[:, 1], np.abs(dep_ep[:, 0])+1e-9))))
    knee = (ang["genou_raq"]+ang["genou_opp"])/2
    speed = np.linalg.norm(np.gradient(XY[:, hit], axis=0), axis=1)*fps
    dnez = np.linalg.norm(XY[:, NOSE]-(XY[:, LA]+XY[:, RA])/2, axis=1)
    body = float(np.nanmedian(dnez))
    if not np.isfinite(body) or body <= 0:
        body = 1.0
    # CALIBRATION : taille réelle du joueur -> mètres par pixel (nez-chevilles ≈ 92 % de la taille ; 85e centile = posture droite)
    stature_px = float(np.nanpercentile(dnez, 85))/0.92
    m_px = (taille_m/stature_px) if (taille_m and np.isfinite(stature_px) and stature_px > 1) else None
    # niveau du sol = chevilles au départ, mais seulement sur les images où elles sont vues
    okpied = np.isfinite(P[:, LA, 1]) & np.isfinite(P[:, RA, 1])
    if okpied.any():
        pieds = (P[okpied, LA, 1]+P[okpied, RA, 1])/2
        n0 = max(3, len(pieds)//8)
        sol_y = float(np.median(pieds[:n0]))
    else:
        n0 = max(3, len(XY)//8)
        sol_y = float(np.median((XY[:n0, LA, 1]+XY[:n0, RA, 1])/2))
    if not np.isfinite(sol_y):
        sol_y = 0.0
    return dict(taille_m=taille_m, m_px=m_px, sol_y=sol_y, stature_px=stature_px, couverture=round(couverture, 3),
                XY=XY, hit=hit, toss=(LW if hit == RW else RW), sh=Sh, el=Eh, ang=ang, elbow=ang["coude"], knee=knee,
                w_elbow=omega(ang["coude"]), w_knee=omega(knee), speed=speed, body=body)


def deviner_vue(P, XY):
    """Devine la position de la caméra : Latérale / Arrière / Face.
    Épaules étroites -> latérale. Sinon : épaule droite du joueur à gauche de l'image -> il regarde la caméra (Face), sinon -> Arrière."""
    larg = np.abs(XY[:, LS, 0]-XY[:, RS, 0]); tronc = np.linalg.norm((XY[:, LS]+XY[:, RS])/2-(XY[:, LH]+XY[:, RH])/2, axis=1)
    r = float(np.median(larg/(tronc+1e-9)))
    signe = float(np.median(XY[:, RS, 0]-XY[:, LS, 0]))      # >0 : épaule droite à droite de l'image = on voit le dos
    if r < 0.47: return "Latérale", r, signe
    return ("Arrière" if signe > 0 else "Face"), r, signe


# ---------------------------------------------------------------- étape 4 : les 8 étapes
def detecter_etapes(M, fps):
    XY, hit, toss, knee, body, speed = M["XY"], M["hit"], M["toss"], M["knee"], M["body"], M["speed"]
    N = len(XY)
    if N < 4:
        raise ValueError("Vidéo trop courte : les huit étapes du service ne peuvent pas être situées")
    wy, ty = XY[:, hit, 1], XY[:, toss, 1]
    if not (np.isfinite(wy).any() and np.isfinite(ty).any()):
        raise ValueError("Poignet non détecté : les étapes du service ne peuvent pas être situées")
    wy, ty = _fill(wy), _fill(ty)
    c = int(np.argmin(wy))
    L = int(np.argmin(knee[:c+1])) if c > 1 else 0
    base = float(np.nanmedian(ty[:max(3, N//20)]))
    if not np.isfinite(base):
        base = float(np.nanmedian(ty))
    up = np.where(ty[:L+1] < base-0.12*body)[0]
    R = int(up[0]) if len(up) else max(1, L//2)
    # Armé : le poignet au plus bas entre le chargement et le contact. La courbe a souvent
    # deux creux presque égaux (descente puis « racket drop ») et argmax tranchait au hasard ;
    # on prend le DERNIER creux proche du maximum, c'est-à-dire celui qui précède la frappe.
    seg = np.arange(L, c+1)
    if len(seg) > 2:
        w = wy[seg]; marge = 0.03*(w.max()-w.min())
        K = int(seg[np.where(w >= w.max()-marge)[0][-1]])
    else:
        K = L
    vmax = speed[K:c+1].max() if c > K else speed.max()
    acc = np.where(speed[K:c+1] > 0.5*vmax)[0]; A = K+int(acc[0]) if len(acc) else K
    D = min(N-1, c+max(1, int(0.06*fps))); F = min(N-1, D+max(1, (N-1-D)//2))
    dep = [0, R, L, K, A, c, D, F]
    for i in range(1, 8): dep[i] = max(dep[i], dep[i-1])
    dep.append(N)
    ph = np.zeros(N, int)
    for k in range(8): ph[dep[k]:dep[k+1]] = k
    return dep, ph


def _v(x):
    """Valeur numérique finie, ou None (None/NaN/infini/texte)."""
    try:
        y = float(x)
    except (TypeError, ValueError):
        return None
    return y if np.isfinite(y) else None


def _moy(*xs):
    vs = [v for v in (_v(x) for x in xs) if v is not None]
    return sum(vs)/len(vs) if vs else None


def _plage(v, lo, hi, tol):
    v = _v(v)
    if v is None: return "na"
    if lo <= v <= hi: return "correct"
    if lo-tol <= v <= hi+tol: return "surveiller"
    return "erreur"


def commentaires(k, a, ctx, douteux=frozenset()):
    """Règles indicatives (2D) -> liste de {statut: correct|surveiller|erreur|na, titre, detail}.

    `douteux` : clés d'angles mal suivis. Les règles qui en dépendent ne sont pas évaluées —
    mieux vaut dire « non mesurable » qu'afficher un jugement fondé sur du bruit.
    Un angle absent (NaN en entrée) donne « non mesuré », jamais une exception.
    """
    out = []
    def add(st, titre, detail="", cle=None):
        if cle and cle in douteux:
            out.append(dict(statut="na", titre=titre, detail="bras mal suivi : non mesurable ici", fiable=False))
        else:
            out.append(dict(statut=st, titre=titre, detail=detail))
    def txt(v, prefixe="", gabarit="{:.0f}°"):
        n = _nombre(v, gabarit)
        return "non mesuré" if n == "non mesuré" else prefixe + n
    genou = _moy(a.get("genou_raq"), a.get("genou_opp"))
    flex = 180-genou if genou is not None else None
    if k == 0:
        add("na", "Position des pieds / pas de contre-rotation du bassin", "non mesurable en 2D")
        add(_plage(flex, 10, 20, 10), "Genoux déverrouillés (flexion 10–20°)", txt(flex, "flexion "))
    elif k == 1:
        add(_plage(a.get("coude_lanceur"), 150, 180, 30), "Bras lanceur tendu vers le haut", txt(a.get("coude_lanceur"), "coude lanceur "), "coude_lanceur")
        add("na", "Lancer trop haut / trop bas / trop à droite", "non mesurable en 2D")
        add(_plage(flex, 20, 40, 10), "Genoux : début de flexion (20–40°)", txt(flex, "flexion "))
    elif k == 2:
        add(_plage(flex, 30, 70, 15), "Flexion des genoux suffisante (30–70°)", txt(flex, "flexion "))
        add(_plage(a.get("tronc"), 0, 15, 10), "Tronc droit (pas de bascule latérale)", txt(a.get("tronc"), "tronc "))
        add("correct" if ctx.get("coude_bas") else "surveiller", "Coude sous la ligne des épaules",
            "oui" if ctx.get("coude_bas") else "coude au-dessus des épaules", "coude")
    elif k == 3:
        add(_plage(a.get("coude"), 90, 120, 15), "Coude fléchi au point bas (90–120°)", txt(a.get("coude"), "coude "), "coude")
        add(_plage(a.get("tronc"), 0, 20, 10), "Pas d'hyper-extension lombaire", txt(a.get("tronc"), "tronc "))
        add(_plage(genou, 140, 180, 20), "Poussée des jambes engagée", txt(genou, "genou moyen "))
    elif k == 4:
        add("na", "Ouverture trop tôt (sur-rotation)", "non mesurable en 2D")
        add(_plage(a.get("epaule"), 80, 120, 15), "Abduction du bras ≈ 100°", txt(a.get("epaule"), "épaule "), "epaule")
    elif k == 5:
        add("na", "Sur-rotation", "non mesurable en 2D")
        add(_plage(a.get("tronc"), 30, 55, 12), "Flexion latérale du tronc", txt(a.get("tronc"), "tronc ") + " (réf. ≈ 42°)")
        r = _v(ctx.get("ratio_contact"))
        if r is not None:
            add("correct" if r >= 1.35 else ("surveiller" if r >= 1.2 else "erreur"),
                "Point de contact haut", _nombre(r, "contact {:.2f}") + " × taille (réf. ≥ 1,35)", "coude")
        add(_plage(a.get("coude"), 150, 180, 10), "Coude presque tendu (flexion ≈ 20°)", txt(a.get("coude"), "coude "), "coude")
        add(_plage(a.get("epaule"), 95, 125, 15), "Abduction du bras ≈ 110°", txt(a.get("epaule"), "épaule "), "epaule")
    elif k == 6:
        add("na", "Pas de rotation sur l'axe long", "non mesurable en 2D")
        add(_plage(a.get("tronc"), 20, 50, 15), "Flexion du tronc (20–50°)", txt(a.get("tronc"), "tronc "))
    else:
        if flex is None:
            add("na", "Réception jambe fléchie", "non mesuré")
        else:
            add("correct" if flex >= 15 else ("surveiller" if flex >= 8 else "erreur"), "Réception jambe fléchie", txt(flex, "flexion "))
        add("na", "Réception derrière la ligne", "non mesurable en 2D")
        add("na", "Réception vers la gauche", "non mesurable en 2D")
    return out


def construire_etapes(M, dep, fps, douteux=frozenset()):
    """`douteux` : clés d'angles mal suivis, marqués non fiables au lieu d'être jugés."""
    XY, N = M["XY"], len(M["XY"]); c = min(dep[5], len(XY)-1); rows = []
    cheville = (XY[:, LA, 1]+XY[:, RA, 1])/2
    wy = XY[:, M["hit"], 1]; m_px = M["m_px"]
    try:
        ratio = float((M["sol_y"]-wy[c])*m_px/M["taille_m"]) if m_px else \
            float((cheville[c]-wy[c])/(M["body"]*1.07+1e-9))
    except (TypeError, ZeroDivisionError):
        ratio = None
    ratio = _v(ratio)
    for k in range(8):
        d = min(dep[k], N-1)
        a = {key: _v(v[d]) for key, v in M["ang"].items()}
        ctx = dict(coude_bas=bool(XY[d, M["el"], 1] > XY[d, M["sh"], 1]), ratio_contact=ratio if k == 5 else None)
        tuiles = []
        for key, lib in ANGLES:
            ref = REPERES[k].get(key)
            st = "neutre" if ref is None else {"correct": "ok", "surveiller": "attention", "erreur": "erreur", "na": "neutre"}[_plage(a[key], ref[0], ref[1], 10)]
            fiable = key not in douteux
            tuiles.append(dict(cle=key, label=lib, valeur=_rond(a[key]), ref=list(ref) if ref else None,
                               statut=st if fiable else "neutre", fiable=fiable))
        mes = {}
        if m_px:
            # la hauteur et la vitesse du poignet viennent du bras frappeur : douteuses avec lui
            mes = dict(hauteur_poignet_m=_rond(float((M["sol_y"]-wy[d])*m_px), 2),
                       vitesse_poignet_ms=_rond(float(M["speed"][d]*m_px), 1),
                       fiable=("coude" not in douteux))
            if k == 5:
                mes["contact_x_taille"] = _rond(ratio, 2)
        rows.append(dict(mesures=mes, numero=k+1, nom=ETAPES[k], nom_en=ETAPES_EN[k], image=int(dep[k]), temps=round(dep[k]/fps, 3),
                         fin=round(dep[k+1]/fps, 3), duree=round((dep[k+1]-dep[k])/fps, 2), angles={kk: _rond(vv) for kk, vv in a.items()},
                         tuiles=tuiles, commentaires=commentaires(k, a, ctx, douteux)))
    return rows


# ---------------------------------------------------------------- étape 5 : images, vidéo annotée, courbes
PAUSE_S = 3.0      # durée de l'arrêt sur chaque étape dans la vidéo « avec pauses »


def _ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe: return exe
    import imageio_ffmpeg; return imageio_ffmpeg.get_ffmpeg_exe()


class _Sortie:
    """Images envoyées directement à ffmpeg, en H.264 lisible par tous les navigateurs.

    Avant : OpenCV écrivait un fichier temporaire en mp4v, que ffmpeg relisait et
    ré-encodait — deux encodages et un décodage par vidéo. Ici, un seul encodage.
    """
    def __init__(self, chemin, largeur, hauteur, fps):
        self.chemin = chemin
        self.p = subprocess.Popen(
            [_ffmpeg(), "-y", "-loglevel", "error",
             "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{largeur}x{hauteur}", "-r", f"{fps:g}", "-i", "pipe:0",
             "-an", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",          # yuv420p exige des dimensions paires
             "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", chemin],
            stdin=subprocess.PIPE, stderr=subprocess.PIPE)

    def write(self, img, fois=1):
        """fois > 1 : la même image répétée (image figée d'un arrêt), sérialisée une seule fois."""
        octets = np.ascontiguousarray(img).tobytes()
        try:
            for _ in range(fois): self.p.stdin.write(octets)
        except (BrokenPipeError, OSError):
            raise RuntimeError(self._erreur())

    def close(self):
        _, err = self.p.communicate()
        if self.p.returncode != 0:
            raise RuntimeError(f"ffmpeg n'a pas pu écrire {os.path.basename(self.chemin)} : "
                               + (err or b"").decode("utf-8", "ignore").strip()[-400:])

    def _erreur(self):
        err = self.p.stderr.read() if self.p.stderr else b""
        return f"ffmpeg s'est arrêté pendant l'écriture de {os.path.basename(self.chemin)} : " \
               + err.decode("utf-8", "ignore").strip()[-400:]


def _police(taille):
    from PIL import ImageFont
    for nom in ("arial.ttf", "DejaVuSans.ttf", "segoeui.ttf"):
        try: return ImageFont.truetype(nom, taille)
        except Exception: pass
    return ImageFont.load_default()


def _police_tenant(txt, largeur, taille_max, mini=12):
    """La plus grande police qui fait tenir txt dans `largeur` pixels.

    Sans ça, une taille calculée sur la hauteur de l'image déborde en largeur sur une
    vidéo filmée en portrait (576 x 1024), et le bandeau se retrouve coupé.
    """
    for t in range(int(taille_max), mini-1, -2):
        f = _police(t)
        try:
            b = f.getbbox(txt); large = b[2]-b[0]
        except Exception:
            large = int(0.55*t*len(txt))
        if large <= largeur: return f, t
    return _police(mini), mini


def _texte(img, xy, txt, font, col_bgr):
    """Texte accentué (PIL) avec une ombre portée, sur une image BGR."""
    from PIL import Image, ImageDraw
    pil = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB)); d = ImageDraw.Draw(pil)
    x, y = xy
    d.text((x+1, y+1), txt, font=font, fill=(0, 0, 0))
    d.text((x, y), txt, font=font, fill=tuple(col_bgr[::-1]))
    return cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)


def _dessiner(im, XY, i, col, hit):
    pt = lambda j: (int(XY[i, j, 0]), int(XY[i, j, 1]))
    for a, b in BONES: cv2.line(im, pt(a), pt(b), col, 2, cv2.LINE_AA)
    for j in (LS, RS, LE, RE, LW, RW, LH, RH, LK, RK, LA, RA): cv2.circle(im, pt(j), 3, (255, 255, 255), -1, cv2.LINE_AA)
    cv2.circle(im, pt(hit), 6, (0, 255, 255), 2, cv2.LINE_AA)


def images_etapes(C, M, dep, out_dir, taille=360):
    """Une image par étape (squelette dessiné, recadrée sur le joueur) : etape_1.jpg ... etape_8.jpg"""
    XY, N = M["XY"], len(C); H, W = C[0].shape[:2]
    for k in range(8):
        i = min(dep[k], N-1); im = C[i].copy(); _dessiner(im, XY, i, COL[k], M["hit"])
        pts = XY[i, [NOSE, LS, RS, LE, RE, LW, RW, LH, RH, LK, RK, LA, RA]]
        x0, y0, x1, y1 = pts[:, 0].min(), pts[:, 1].min(), pts[:, 0].max(), pts[:, 1].max()
        s = max(x1-x0, y1-y0)*1.6+30; cx, cy = (x0+x1)/2, (y0+y1)/2
        cadrage = _recadrer(im, cx, cy, s, taille, cv2.INTER_AREA)
        crop = cadrage[0] if cadrage else cv2.resize(im, (taille, taille), interpolation=cv2.INTER_AREA)
        cv2.rectangle(crop, (0, 0), (34, 28), (60, 30, 20), -1)
        cv2.putText(crop, str(k+1), (9, 21), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2, cv2.LINE_AA)
        cv2.imwrite(os.path.join(out_dir, f"etape_{k+1}.jpg"), crop, [cv2.IMWRITE_JPEG_QUALITY, 88])


def annoter(C, M, dep, ph, fps, out_mp4, out_pauses=None, pause_s=PAUSE_S):
    """Vidéo annotée (squelette + nom de l'étape + frise de progression).

    out_mp4    : vidéo à la vitesse réelle (celle que le lecteur de l'interface pilote).
    out_pauses : même vidéo, mais ARRÊTÉE pause_s secondes sur la première image de chacune
                 des 8 étapes (l'arrêt est dans le fichier : visible aussi hors de l'appli).
    Retourne les instants (s) des pauses dans out_pauses.
    """
    XY, hit = M["XY"], M["hit"]; N = len(C); Hh, Ww = C[0].shape[:2]; BAR = 34
    vw = _Sortie(out_mp4, Ww, Hh+BAR, fps)
    vw2 = _Sortie(out_pauses, Ww, Hh+BAR, fps) if out_pauses else None
    # tailles ajustées pour tenir dans la largeur, et identiques pour les 8 étapes
    # (on dimensionne sur le libellé le plus long)
    long_haut = max((f"{k+1}. {ETAPES[k]}" for k in range(8)), key=len)
    long_gros = max((f"Étape {k+1}/8 — {ETAPES[k]}" for k in range(8)), key=len)
    long_petit = max((f"{ETAPES_EN[k]} · arrêt {pause_s:.0f} s" for k in range(8)), key=len)
    font, _ = _police_tenant(long_haut, Ww-18, max(14, Hh//28))
    gros, t_gros = _police_tenant(long_gros, Ww-24, max(19, Hh//15))
    petit, _ = _police_tenant(long_petit, Ww-24, max(13, Hh//32))
    nimg = max(1, int(round(pause_s*fps)))              # nombre d'images figées par étape
    arrets = {}                                          # image d'origine -> étapes qui y commencent
    for k in range(8): arrets.setdefault(int(dep[k]), []).append(k)

    def composer(i, k, arret=False):
        im = C[i].copy(); col = COL[k]; _dessiner(im, XY, i, col, hit)
        im = _texte(im, (8, 6), f"{k+1}. {ETAPES[k]}", font, col)
        if arret:                                        # bandeau bien lisible pendant l'arrêt
            y = max(0, Hh-int(max(58, Hh*0.17)))
            ov = im.copy(); cv2.rectangle(ov, (0, y), (Ww, Hh), (18, 18, 18), -1)
            im = cv2.addWeighted(ov, .62, im, .38, 0)
            im = _texte(im, (12, y+6), f"Étape {k+1}/8 — {ETAPES[k]}", gros, col)
            im = _texte(im, (12, y+10+int(t_gros*1.15)), f"{ETAPES_EN[k]} · arrêt {pause_s:.0f} s", petit, (210, 210, 210))
        bar = np.zeros((BAR, Ww, 3), np.uint8)
        for q in range(8):
            xa, xb = int(dep[q]/N*Ww), int(dep[q+1]/N*Ww)
            cv2.rectangle(bar, (xa, 4), (max(xb-1, xa+1), BAR-4), COL[q] if q <= k else tuple(v//4 for v in COL[q]), -1)
        cv2.line(bar, (int(i/N*Ww), 0), (int(i/N*Ww), BAR), (255, 255, 255), 2)
        return np.vstack([im, bar])

    for i in range(N):
        img = composer(i, int(ph[i]))
        vw.write(img)
        if vw2 is not None:
            for k in arrets.get(i, []):
                vw2.write(composer(i, k, arret=True), nimg)
            vw2.write(img)
    vw.close()
    if vw2 is not None: vw2.close()
    # dans out_pauses, les k arrêts précédents décalent tout de k*nimg images
    return [round((dep[k]+nimg*k)/fps, 3) for k in range(8)]


ENCRE, PANNEAU, TRAIT = "#081520", "#0d2030", "#1b3b4e"
CRAIE, BRUME, CYAN, AMBRE = "#e6f2f6", "#8aa6b6", "#2fc2e3", "#ffc83c"


def courbes(M, dep, fps, out_png):
    """Courbes aux couleurs de l'interface (fond sombre, bandes = couleurs des 8 étapes)."""
    import matplotlib
    matplotlib.use("Agg", force=True)
    import matplotlib.pyplot as plt                 # import tardif : lourd et non thread-safe
    N = len(M["XY"]); t = np.arange(N)/fps; wy = M["XY"][:, M["hit"], 1]
    if M["m_px"]: hy, hl = (M["sol_y"]-wy)*M["m_px"], "Hauteur du poignet (m)"
    else: hy, hl = -wy, "Hauteur du poignet (px)"
    # une seule figure à la fois : deux analyses concurrentes se corrompent sinon
    with _PLOT_LOCK:
        fig, ax = plt.subplots(3, 1, figsize=(10, 8), sharex=True, facecolor=ENCRE)
        try:
            series = [([(hy, CYAN, None)], hl),
                      ([(M["knee"], CYAN, "genou"), (M["elbow"], AMBRE, "coude")], "Angles genou / coude (°)"),
                      ([(M["w_knee"], CYAN, "genou"), (M["w_elbow"], AMBRE, "coude")], "Vitesse angulaire (°/s)")]
            for a_, (courbes_, lab) in zip(ax, series):
                a_.set_facecolor(PANNEAU)
                for q in range(8): a_.axvspan(dep[q]/fps, dep[q+1]/fps, color=np.array(COL[q][::-1])/255, alpha=.13, lw=0)
                a_.grid(True, color=TRAIT, lw=.6, alpha=.8)
                for y, c, nom in courbes_: a_.plot(t, y, color=c, lw=1.7, label=nom)
                a_.set_ylabel(lab, fontsize=9.5, color=CRAIE)
                a_.tick_params(colors=BRUME, labelsize=8.5)
                for s in a_.spines.values(): s.set_color(TRAIT)
            for q in range(8):
                ax[0].text(dep[q]/fps, ax[0].get_ylim()[1], f" {q+1}", va="top", ha="left", fontsize=8.5,
                           color=np.array(COL[q][::-1])/255, weight="bold")
            leg = ax[1].legend(fontsize=8.5, facecolor=ENCRE, edgecolor=TRAIT, labelcolor=CRAIE)
            leg.get_frame().set_alpha(.9)
            ax[2].set_xlabel("temps (s)", fontsize=9.5, color=CRAIE)
            fig.tight_layout(); fig.savefig(out_png, dpi=110, facecolor=ENCRE)
        finally:
            plt.close(fig)


# ---------------------------------------------------------------- orchestration
def analyser(video_path, out_dir, progress=lambda etape, p: None, vue="auto", garder_temps=True, taille_cm=None,
             debut=None, fin=None):
    os.makedirs(out_dir, exist_ok=True)
    chrono = {}; jalon = [time.perf_counter()]
    def top(nom):
        jalon.append(time.perf_counter()); chrono[nom] = round(jalon[-1]-jalon[-2], 1)
    progress("Lecture et nettoyage de la vidéo", 0.02)
    fr, fps = lire_video(video_path, debut, fin)
    C, infos = nettoyer(fr, fps, vue, garder_temps, debut=debut, fin=fin); del fr
    top("lecture")
    progress("Détection de la pose", 0.1)
    pas = max(1, int(round(fps/CIBLE_FPS)))      # 60 i/s -> une image sur deux pour la passe large
    P, vus = extraire_pose(C, fps, lambda p: progress("Détection de la pose", 0.1+0.5*p), pas)
    top("pose")
    progress("Calcul des angles", 0.62)
    M = metriques(P, fps, (taille_cm/100.0) if taille_cm else None)
    # la vidéo est-elle exploitable ? on le sait dès que la pose est faite, avant de
    # dépenser le temps des vidéos annotées
    XY = M["XY"]
    ep = (XY[:, LS, 1]+XY[:, RS, 1])/2; ha = (XY[:, LH, 1]+XY[:, RH, 1])/2
    poignet = np.fmin(XY[:, LW, 1], XY[:, RW, 1])
    haut = float(np.nanmax((ep-poignet)/np.maximum(np.abs(ha-ep), 1.0)))
    diag = diagnostic(P, vus, C[0].shape[0], haut >= 0.8)
    diag["poignet_sur_tronc"] = round(haut, 2)
    if diag["probleme"]: raise ValueError(diag["probleme"])
    progress("Détection des 8 étapes", 0.68)
    dep, ph = detecter_etapes(M, fps)
    etapes = construire_etapes(M, dep, fps, angles_douteux(diag))
    top("angles")
    progress("Images des étapes", 0.7)
    images_etapes(C, M, dep, out_dir)
    top("images")
    progress("Création de la vidéo annotée (+ arrêts de 3 s)", 0.75)
    temps_pauses = annoter(C, M, dep, ph, fps, os.path.join(out_dir, "service_annote.mp4"),
                           os.path.join(out_dir, "service_etapes.mp4") if VIDEO_ETAPES else None, PAUSE_S)
    top("videos")
    progress("Courbes", 0.95)
    courbes(M, dep, fps, os.path.join(out_dir, "courbes.png"))
    top("courbes")
    chrono["total"] = round(jalon[-1]-jalon[0], 1)
    log.info("chrono : %s", ", ".join(f"{k} {v}s" for k, v in chrono.items()))
    vue_auto, r_ep, vis_face = deviner_vue(P, M["XY"])
    mesures = {}
    if M["m_px"]:
        # Décollage AU CONTACT, mesuré sur le PIED LE PLUS BAS : c'est la définition des
        # références ATP (20-30 cm). Moyenner les deux chevilles et prendre le maximum sur
        # tout le clip — ce que faisait la version précédente — mélangeait un pied au sol
        # avec la jambe arrière lancée en arabesque, mesurée jusqu'à 1,06 m : le « saut »
        # ressortait à 64 cm là où le décollage réel au contact vaut 31 cm.
        pied_bas = np.maximum(M["XY"][:, LA, 1], M["XY"][:, RA, 1])
        pied_haut = np.minimum(M["XY"][:, LA, 1], M["XY"][:, RA, 1])
        c = min(dep[5], len(C)-1)
        a, b = dep[3], min(dep[6], len(C)-1)
        mesures = dict(taille_cm=taille_cm, echelle_cm_par_px=_rond(M["m_px"]*100, 3),
                       fiable_poignet=("coude" not in angles_douteux(diag)), contact_m=etapes[5]["mesures"]["hauteur_poignet_m"],
                       contact_x_taille=etapes[5]["mesures"].get("contact_x_taille"),
                       saut_cm=_rond(max(0.0, float(M["sol_y"]-pied_bas[c]))*M["m_px"]*100),
                       arabesque_cm=_rond(max(0.0, float(M["sol_y"]-pied_haut[c:].min()))*M["m_px"]*100),
                       vitesse_poignet_max_ms=_rond(float(M["speed"][a:b+1].max()*M["m_px"]), 1))
    res = dict(vue_auto=vue_auto, orientation=dict(largeur_epaules_sur_tronc=_rond(r_ep, 2), signe_epaules_px=_rond(vis_face, 1)), mesures=mesures, fps=fps, images=len(C), duree=round(len(C)/fps, 2), main="droite" if M["hit"] == RW else "gauche",
               coupe=dict(debut=debut, fin=fin, auto=bool(debut is None and fin is None and garder_temps)),
               video_pauses=(dict(fichier="service_etapes.mp4", pause_s=PAUSE_S, temps=temps_pauses,
                                  duree=round((len(C)+8*max(1, int(round(PAUSE_S*fps))))/fps, 2))
                             if VIDEO_ETAPES else None),
               pose_detectee=_rond(float(np.isfinite(P[vus, 0, 0]).mean()), 3), nettoyage=infos, etapes=etapes,
               diagnostic=diag,
               calcul=dict(chrono_s=chrono, pas=pas, images_analysees=int(vus.sum()), cible_fps=CIBLE_FPS,
                           mode_video=MODE_VIDEO, modele=MODELE))
    # write atomique + JSON strict : un arrêt au milieu ne laisse pas un resultat.json tronqué,
    # et aucun NaN (que JSON.parse refuserait) n'atteint le navigateur.
    propre = _json_propre(res)
    tmp = os.path.join(out_dir, "resultat.json.tmp")
    with open(tmp, "w", encoding="utf-8") as fh:      # utf-8 obligatoire sous Windows (≈, é, °...)
        json.dump(propre, fh, ensure_ascii=False, indent=1, allow_nan=False)
    os.replace(tmp, os.path.join(out_dir, "resultat.json"))
    progress("Terminé", 1.0)
    return propre