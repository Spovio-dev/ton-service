"""Bilan PDF mesuré d'un service, comparé aux références Top 100 ATP.

Tout ce qui est imprimé vient de resultat.json. Un paramètre que la vidéo ne permet pas
de mesurer est écrit « non évaluable » avec sa référence : c'est la règle de ce bilan, et
c'est aussi ce que fait le bilan de référence (12 paramètres sur 24 y sont non évaluables).
La colonne FIAB. est déduite du diagnostic de prise de vue, pas déclarée à la main :
  A  comptage d'images (instants, durées)
  B  grand segment bien suivi (tronc, genoux, bassin) sur une image exploitable
  C  joueur trop petit dans l'image, ou membre mal suivi -> à ne pas utiliser seul
"""
import math
import os
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer,
                                Table, TableStyle, Image)

# --- charte, reprise de l'interface mais sur fond blanc (le bilan s'imprime) -----------
ENCRE = colors.HexColor("#0d2030")
CYAN = colors.HexColor("#1b7fa8")
BLEU = colors.HexColor("#2878d8")
GRIS = colors.HexColor("#5e7a8a")
FILET = colors.HexColor("#c9d8e0")
FOND = colors.HexColor("#f2f7f9")
OK = colors.HexColor("#1b7f4b")
VEILLE = colors.HexColor("#b26a00")
ALERTE = colors.HexColor("#b3202c")

S = {
    "titre": ParagraphStyle("titre", fontName="Helvetica-Bold", fontSize=17, leading=20, textColor=ENCRE),
    "sstitre": ParagraphStyle("sstitre", fontName="Helvetica", fontSize=9.5, leading=13, textColor=GRIS),
    "h2": ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=12, leading=15, textColor=ENCRE,
                         spaceBefore=10, spaceAfter=5),
    "h3": ParagraphStyle("h3", fontName="Helvetica-Bold", fontSize=9.5, leading=12, textColor=ENCRE),
    "corps": ParagraphStyle("corps", fontName="Helvetica", fontSize=9, leading=12.5, textColor=ENCRE, alignment=TA_LEFT),
    "petit": ParagraphStyle("petit", fontName="Helvetica", fontSize=7.6, leading=10, textColor=GRIS),
    "cell": ParagraphStyle("cell", fontName="Helvetica", fontSize=7.6, leading=9.6, textColor=ENCRE),
    "cellg": ParagraphStyle("cellg", fontName="Helvetica", fontSize=7.6, leading=9.6, textColor=GRIS),
    "tuile_v": ParagraphStyle("tuile_v", fontName="Helvetica-Bold", fontSize=15, leading=17, textColor=ENCRE),
    "tuile_l": ParagraphStyle("tuile_l", fontName="Helvetica", fontSize=7.6, leading=9.5, textColor=GRIS),
}


# ---------------------------------------------------------------- les paramètres du bilan
def _ang(res, k, cle):
    """Angle `cle` à l'étape k (1..8), ou None si absent/non fini."""
    try:
        v = float(res["etapes"][k-1]["angles"][cle])
    except Exception:
        return None
    return v if math.isfinite(v) else None


def _mes(res, cle):
    v = (res.get("mesures") or {}).get(cle)
    if not isinstance(v, (int, float)) or not math.isfinite(float(v)):
        return None
    return float(v)


def _txt_ang(res, k, cle, gabarit="{:.0f}°"):
    """Angle formaté, ou « non mesuré » : une analyse faite avant l'ajout d'un angle ne l'a pas."""
    v = _ang(res, k, cle)
    return gabarit.format(v) if v is not None else "non mesuré"


def _duree(res, a, b):
    """Durée entre deux étapes, en secondes."""
    try: return round(res["etapes"][b-1]["temps"]-res["etapes"][a-1]["temps"], 2)
    except Exception: return None


# plage=(min, max) conforme ; seuil=x -> conforme si <= x ; None -> repère de suivi
PARAMETRES = [
    # (catégorie, libellé, instant, valeur, unité, plage, seuil, référence ATP, bras, famille)
    ("Positionnels", "Hauteur du poignet frappeur au contact", "Contact",
     lambda r: _ang(r, 6, "_poignet_m"), "m", None, None, "Pas de valeur chiffrée", True, "bras"),
    ("Positionnels", "Hauteur de balle au contact, en % de la taille", "Contact",
     lambda r: (_mes(r, "contact_x_taille") or 0)*100 or None, "%", (145, 150), None,
     "145-150 % (1,45-1,50 x la taille)", True, "bras"),
    ("Positionnels", "Hauteur de décollage au contact", "Contact",
     lambda r: _mes(r, "saut_cm"), "cm", (20, 30), None, "20-30 cm", False, "jambes"),
    ("Positionnels", "Jambe arrière relevée après l'impact", "Finition",
     lambda r: _mes(r, "arabesque_cm"), "cm", None, None, "Jambe arrière relevée haut", False, "jambes"),
    ("Positionnels", "Position du contact vers l'avant", "Contact",
     lambda r: None, "cm", None, None, "60-70 cm depuis le pied avant", False, "nonmesurable"),
    ("Positionnels", "Position latérale du contact", "Contact",
     lambda r: None, "cm", None, None, "15-20 cm côté non raquette", False, "nonmesurable"),
    ("Positionnels", "Régularité du contact d'un service à l'autre", "Plusieurs services",
     lambda r: None, "cm", None, None, "Écarts-types de quelques cm", False, "nonmesurable"),

    ("Angulaires", "Genou côté raquette à la flexion maximale", "Chargement",
     lambda r: _ang(r, 3, "genou_raq"), "°", (90, 110), None, "100 +/- 10°", False, "jambes"),
    ("Angulaires", "Genou côté opposé à la flexion maximale", "Chargement",
     lambda r: _ang(r, 3, "genou_opp"), "°", (80, 109), None, "90-99 +/- 10°", False, "jambes"),
    ("Angulaires", "Inclinaison de la ligne des épaules à l'armé", "Armé",
     lambda r: _ang(r, 4, "epaules_horizon"), "°", (27, 43), None, "35 +/- 8°", False, "tronc"),
    ("Angulaires", "Inclinaison du tronc en fin de lancer", "Armé",
     lambda r: _ang(r, 4, "tronc"), "°", None, 15, "< 10-15° (au-delà : risque abdominal)", False, "tronc"),
    ("Angulaires", "Coude fléchi au point bas", "Armé",
     lambda r: _ang(r, 4, "coude"), "°", (90, 120), None, "90-120°", True, "bras"),
    ("Angulaires", "Abduction du bras au contact", "Contact",
     lambda r: _ang(r, 6, "epaule"), "°", (95, 125), None, "95-125°", True, "bras"),
    ("Angulaires", "Coude presque tendu au contact", "Contact",
     lambda r: _ang(r, 6, "coude"), "°", (150, 180), None, "150-180°", True, "bras"),
    ("Angulaires", "Séparation hanches / épaules en fin de préparation", "Armé",
     lambda r: None, "°", None, None, "0-30° (rotation horizontale)", False, "nonmesurable"),

    ("Temporels", "Lâcher de balle -> contact", "Étapes 2 à 6",
     lambda r: _duree(r, 2, 6), "s", None, None, "Repère de suivi", False, "temps"),
    ("Temporels", "Armé -> contact", "Étapes 4 à 6",
     lambda r: _duree(r, 4, 6), "s", None, None, "Repère de suivi", False, "temps"),
    ("Temporels", "Chargement -> contact", "Étapes 3 à 6",
     lambda r: _duree(r, 3, 6), "s", None, None, "Repère de suivi", False, "temps"),
    ("Temporels", "Contact -> réception", "Étapes 6 à 8",
     lambda r: _duree(r, 6, 8), "s", None, None, "Repère de suivi", False, "temps"),

    ("Vitesses", "Pointe de vitesse du poignet", "Armé -> décélération",
     lambda r: _mes(r, "vitesse_poignet_max_ms"), "m/s", None, None,
     "Pas de référence (sous-estimé à 30 i/s)", True, "bras"),
    ("Vitesses", "Vitesse de la balle", "Contact",
     lambda r: None, "km/h", None, None, "Radar nécessaire", False, "nonmesurable"),
    ("Vitesses", "Vitesse de la raquette", "Contact",
     lambda r: None, "km/h", None, None, "Non mesurable à cette cadence", False, "nonmesurable"),
]

# conseils rattachés à un paramètre hors référence
PISTES = {
    "Hauteur de balle au contact, en % de la taille": (
        "Gagner de la hauteur au contact : frapper plus haut, bras plus tendu.",
        "Pliométrie des mollets, sauts verticaux depuis la position de service.",
        "Balle au contact >= 145 % de la taille."),
    "Hauteur de décollage au contact": (
        "Ajuster la poussée des jambes.",
        "Arrêt de 2 s en position de chargement, puis extension explosive.",
        "Décollage entre 20 et 30 cm."),
    "Genou côté raquette à la flexion maximale": (
        "Équilibrer la flexion des deux genoux autour de 100°.",
        "Squats unipodaux ; chargement filmé de dos.",
        "Genoux entre 95° et 105°."),
    "Genou côté opposé à la flexion maximale": (
        "Équilibrer la flexion des deux genoux autour de 95°.",
        "Squats unipodaux ; chargement filmé de dos.",
        "Genoux entre 90° et 100°."),
    "Inclinaison de la ligne des épaules à l'armé": (
        "Travailler l'inclinaison des épaules vers la balle.",
        "Services au ralenti en cherchant l'épaule frappeuse sous la balle.",
        "Inclinaison autour de 35°."),
    "Inclinaison du tronc en fin de lancer": (
        "Limiter le recul des épaules ; mettre les abdominaux en tension par la rotation "
        "plutôt que par l'extension.",
        "Gainage latéral et obliques ; services filmés de côté en visant un tronc plus vertical.",
        "Inclinaison <= 10-15°, aucune douleur abdominale."),
}


def _fiabilite(res, famille, bras_douteux):
    """A : comptage d'images. B : grand segment sur une image exploitable. C : à ne pas utiliser seul."""
    d = res.get("diagnostic") or {}
    part = d.get("part_hauteur", 0) or 0
    if famille == "nonmesurable": return "—"
    if famille == "temps": return "A" if (d.get("joueur_suivi", 1) or 1) >= 0.9 else "B"
    if famille == "bras" and bras_douteux: return "C"
    if part < 0.25: return "C"
    return "B"


def evaluer(res):
    """Chaque paramètre -> (catégorie, libellé, instant, mesuré, référence, verdict, couleur, fiab)."""
    d = res.get("diagnostic") or {}
    douteux = set(d.get("angles_douteux") or [])
    bras_douteux = bool(douteux & {"coude", "epaule", "coude_lanceur"})
    lignes = []
    for cat, lib, instant, extrait, unite, plage, seuil, ref, est_bras, famille in PARAMETRES:
        # cas particulier : hauteur du poignet au contact, lue dans les mesures de l'étape
        if lib.startswith("Hauteur du poignet"):
            try:
                v = (res["etapes"][5].get("mesures") or {}).get("hauteur_poignet_m")
            except (KeyError, IndexError):
                v = None
            if not isinstance(v, (int, float)) or not math.isfinite(float(v)):
                v = None
        else:
            try: v = extrait(res)
            except Exception: v = None
        fiab = _fiabilite(res, famille, bras_douteux)
        if famille == "nonmesurable" or v is None:
            lignes.append((cat, lib, instant, "Non mesurable avec cette vidéo", ref, "Non évaluable", GRIS, fiab))
            continue
        # mètres et secondes au centième ; degrés, pourcents et centimètres entiers et collés
        if unite in ("m", "s", "m/s"): txt = f"{v:.2f} {unite}"
        elif unite in ("cm", "km/h"): txt = f"{v:.0f} {unite}"
        else: txt = f"{v:.0f}{unite}"                      # degrés et pourcents collés
        if est_bras and bras_douteux:
            lignes.append((cat, lib, instant, f"{txt} (écarté)", ref,
                           "Non évaluable : bras mal suivi", GRIS, fiab))
            continue
        if plage:
            if plage[0] <= v <= plage[1]: verdict, col = "Conforme", OK
            elif v < plage[0]: verdict, col = "Sous la référence", VEILLE if v > plage[0]*0.85 else ALERTE
            else: verdict, col = "Au-dessus de la référence", VEILLE if v < plage[1]*1.15 else ALERTE
        elif seuil is not None:
            verdict, col = ("Conforme", OK) if v <= seuil else ("À travailler : au-dessus du seuil", ALERTE)
        else:
            verdict, col = "Repère de suivi", GRIS
        lignes.append((cat, lib, instant, txt, ref, verdict, col, fiab))
    return lignes


# ---------------------------------------------------------------- briques de mise en page
def _tuile(valeur, legende, reference):
    inner = [[Paragraph(valeur, S["tuile_v"])],
             [Paragraph(legende, S["tuile_l"])],
             [Paragraph(reference, S["tuile_l"])]]
    t = Table(inner, colWidths=[52*mm])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), FOND),
                           ("BOX", (0, 0), (-1, -1), 0.5, FILET),
                           ("LEFTPADDING", (0, 0), (-1, -1), 7), ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                           ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return t


def _tableau(entetes, lignes, largeurs, couleurs_verdict=None):
    data = [[Paragraph(f"<b>{h}</b>", S["cellg"]) for h in entetes]]
    for i, l in enumerate(lignes):
        data.append([c if isinstance(c, Table) else Paragraph(str(c), S["cell"]) for c in l])
    t = Table(data, colWidths=largeurs, repeatRows=1)
    style = [("LINEBELOW", (0, 0), (-1, 0), 0.7, ENCRE),
             ("LINEBELOW", (0, 1), (-1, -2), 0.25, FILET),
             ("VALIGN", (0, 0), (-1, -1), "TOP"),
             ("TOPPADDING", (0, 0), (-1, -1), 3.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
             ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4)]
    for i, c in enumerate(couleurs_verdict or []):
        if c is not None: style.append(("TEXTCOLOR", (-2, i+1), (-2, i+1), c))
    t.setStyle(TableStyle(style))
    return t


def _pied(canvas, doc, titre):
    canvas.saveState()
    canvas.setStrokeColor(FILET); canvas.setLineWidth(0.5)
    canvas.line(15*mm, 14*mm, A4[0]-15*mm, 14*mm)
    canvas.setFont("Helvetica", 7); canvas.setFillColor(GRIS)
    canvas.drawString(15*mm, 10*mm, titre)
    canvas.drawRightString(A4[0]-15*mm, 10*mm, f"{doc.page}")
    canvas.restoreState()


def construire(res, meta, vue, dossier, sortie):
    """Écrit le bilan PDF de la vue `vue` de la séance `meta` dans `sortie`."""
    d = res.get("diagnostic") or {}
    mes = dict(res.get("mesures") or {})
    for cle, v in list(mes.items()):        # un NaN hérité d'une ancienne analyse devient None
        if isinstance(v, (int, float)) and not isinstance(v, bool) and not math.isfinite(float(v)):
            mes[cle] = None
    etapes = res["etapes"]
    nom = meta.get("nom") or "Service"
    taille = meta.get("taille_cm")
    titre_pied = f"SPOVIO · Bilan mesuré · {nom} · {vue['label']}"

    doc = BaseDocTemplate(sortie, pagesize=A4, leftMargin=15*mm, rightMargin=15*mm,
                          topMargin=14*mm, bottomMargin=18*mm, title=f"Bilan {nom}", author="Spovio")
    cadre = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="n")
    doc.addPageTemplates([PageTemplate(id="p", frames=[cadre],
                                       onPage=lambda c, dd: _pied(c, dd, titre_pied))])
    f = []
    lignes = evaluer(res)

    # ---------------- page 1 : identité, synthèse, méthode
    f.append(Paragraph("BILAN MESURÉ · RÉFÉRENCES TOP 100 ATP", S["titre"]))
    main = res.get("main", "?")
    f.append(Paragraph(f"{nom} · {vue['label']} · main {main}"
                       f"{f' · joueur {taille:.0f} cm' if taille else ''}", S["sstitre"]))
    f.append(Paragraph(f"Vidéo {res['images']} images à {res['fps']:.0f} i/s · "
                       f"{res['duree']} s analysées · modèle {res.get('calcul', {}).get('modele', 'full')}",
                       S["sstitre"]))
    f.append(Spacer(1, 7))

    contact_pc = (mes.get("contact_x_taille") or 0)*100
    bras_douteux = bool(set(d.get("angles_douteux") or []) & {"coude", "epaule"})
    tuiles = [
        _tuile(f"{mes['contact_m']:.2f} m" if mes.get("contact_m") and not bras_douteux else "non évaluable",
               "hauteur de balle au contact (sol -> poignet)",
               "Top 100 ATP : 1,45-1,50 × la taille" + (f" (env. {taille*1.45/100:.2f}-{taille*1.50/100:.2f} m)" if taille else "")),
        _tuile(f"{contact_pc:.0f} %" if contact_pc and not bras_douteux else "non évaluable",
               "contact en % de la taille", "Top 100 ATP : 145-150 %"),
        _tuile(f"{mes['saut_cm']:.0f} cm" if mes.get("saut_cm") is not None else "non évaluable",
               "décollage au contact", "Top 100 ATP : 20-30 cm"),
        _tuile(f"{_txt_ang(res, 3, 'genou_raq')} / {_txt_ang(res, 3, 'genou_opp')}",
               "genoux côté raquette / opposé au chargement", "Top 100 ATP : 100 ± 10° / 90-99 ± 10°"),
        _tuile(_txt_ang(res, 4, "epaules_horizon"), "inclinaison des épaules à l'armé",
               "Top 100 ATP : 35 ± 8°"),
        _tuile(_txt_ang(res, 4, "tronc"), "inclinaison du tronc en fin de lancer",
               "seuil : < 10-15°"),
    ]
    f.append(Paragraph("Synthèse", S["h2"]))
    g = Table([[tuiles[0], tuiles[1], tuiles[2]], [tuiles[3], tuiles[4], tuiles[5]]],
              colWidths=[58*mm]*3)
    g.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 0),
                           ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                           ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 6)]))
    f.append(g)

    conformes = [l for l in lignes if l[5] == "Conforme"]
    travailler = [l for l in lignes if l[5].startswith("À travailler") or "référence" in l[5]]
    nonev = [l for l in lignes if l[5].startswith("Non évaluable")]
    f.append(Paragraph(
        f"Sur {len(lignes)} paramètres du bilan, <b>{len(conformes)}</b> sont conformes aux références "
        f"Top 100 ATP, <b>{len(travailler)}</b> sont hors référence et <b>{len(nonev)}</b> ne sont pas "
        f"évaluables avec cette vidéo. "
        + (f"Le bras frappeur étant mal suivi (longueur instable à {d.get('bras_instable', 0)*100:.0f} %), "
           "tous les angles de coude et d'épaule et la hauteur de contact sont écartés : "
           "seuls le tronc, les genoux, le décollage et la chronologie sont exploitables. "
           if bras_douteux else "")
        + f"Le joueur occupe {(d.get('part_hauteur') or 0)*100:.0f} % de la hauteur de l'image.",
        S["corps"]))

    if not d:
        f.append(Spacer(1, 4))
        f.append(Paragraph(
            "<b>Analyse antérieure au contrôle de qualité.</b> Cette séance a été calculée avant "
            "l'ajout du contrôle de suivi des membres : aucun angle n'a pu être écarté "
            "automatiquement. Relance l'analyse de la vidéo pour obtenir un bilan dont la "
            "fiabilité est vérifiée.", S["corps"]))
    f.append(Paragraph("Méthode et validité des mesures", S["h2"]))
    net = res.get("nettoyage", {})
    meth = [
        [Paragraph("<b>ÉCHELLE ET CADENCE</b>", S["cellg"]), Paragraph("<b>CE QUI EST MESURÉ</b>", S["cellg"])],
        [Paragraph(
            f"Une vue, {res['fps']:.0f} images/s. Échelle calibrée sur la taille du joueur "
            f"({taille:.0f} cm ; distance nez-cheville = 0,92 × taille) : "
            f"{mes.get('echelle_cm_par_px', 0):.3f} cm par pixel. "
            f"Caméra non calibrée : l'échelle suppose l'objectif perpendiculaire au joueur et une "
            f"distance constante. Le joueur occupe {(d.get('part_hauteur') or 0)*100:.0f} % de la hauteur "
            f"de l'image. Posture retrouvée sur {res['pose_detectee']*100:.0f} % des images analysées. "
            f"Recadrage {net.get('bandes_noires', '')}, {net.get('temps', '')}.", S["cell"]),
         Paragraph(
            "Angles mesurés dans le plan de l'image (2D) : une rotation hors de ce plan n'est pas "
            "mesurable. Les instants des 8 étapes viennent de la trajectoire du poignet et de la "
            "flexion des genoux ; précision ± 1 image "
            f"(± {1000/res['fps']:.0f} ms). La stabilité de la longueur du bras sert de contrôle : "
            f"bras frappeur {d.get('bras_instable', 0)*100:.0f} %, bras lanceur "
            f"{d.get('bras_lanceur_instable', 0)*100:.0f} % (acceptable sous 22 %). "
            "Vitesses de balle et de raquette, rotations et position de la balle ne sont pas "
            "mesurables avec une seule caméra à cette cadence.", S["cell"])],
    ]
    t = Table(meth, colWidths=[88*mm, 88*mm])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), 0.7, ENCRE),
                           ("LEFTPADDING", (0, 0), (0, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                           ("TOPPADDING", (0, 0), (-1, -1), 4)]))
    f.append(t)

    # ---------------- pages 2-3 : les 8 étapes
    from reportlab.platypus import PageBreak
    f.append(PageBreak())
    f.append(Paragraph("Les huit étapes du service", S["h2"]))
    f.append(Paragraph("Instants détectés sur la vidéo analysée. Les angles écartés sont ceux qui "
                       "dépendent d'un membre mal suivi.", S["petit"]))
    f.append(Spacer(1, 4))
    cases = []
    for k, e in enumerate(etapes):
        img = os.path.join(dossier, f"etape_{k+1}.jpg")
        bloc = []
        if os.path.exists(img): bloc.append(Image(img, width=40*mm, height=40*mm))
        bloc.append(Paragraph(f"<b>{k+1}. {e['nom']}</b>", S["h3"]))
        bloc.append(Paragraph(f"{e['nom_en']} · {e['temps']:.2f} s", S["petit"]))
        util = [t for t in e["tuiles"] if t.get("fiable", True)][:4]
        for t in util:
            ref = f" (réf. {t['ref'][0]}-{t['ref'][1]}°)" if t.get("ref") else ""
            bloc.append(Paragraph(f"{t['label']} : <b>{t['valeur']}°</b>{ref}", S["cell"]))
        ecartes = [t["label"] for t in e["tuiles"] if not t.get("fiable", True)]
        if ecartes:
            bloc.append(Paragraph("écartés : " + ", ".join(ecartes), S["petit"]))
        cases.append(bloc)
    for debut in (0, 4):
        t = Table([[Table([[x] for x in c], colWidths=[41*mm]) for c in cases[debut:debut+4]]],
                  colWidths=[44*mm]*4)
        t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
                               ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
        f.append(t)

    # ---------------- page suivante : courbes
    courbes = os.path.join(dossier, "courbes.png")
    if os.path.exists(courbes):
        f.append(PageBreak())
        f.append(Paragraph("Courbes du service", S["h2"]))
        f.append(Paragraph("Hauteur du poignet frappeur, angles genou et coude, vitesses angulaires. "
                           "Les bandes colorées sont les huit étapes.", S["petit"]))
        f.append(Spacer(1, 4))
        f.append(Image(courbes, width=170*mm, height=136*mm))
        chrono = [[f"{k+1}. {e['nom']}", f"{e['temps']:.2f} s", f"{e['duree']:.2f} s"] for k, e in enumerate(etapes)]
        f.append(Spacer(1, 6))
        f.append(Paragraph("Chronologie des étapes", S["h3"]))
        f.append(_tableau(["ÉTAPE", "INSTANT", "DURÉE"], chrono, [100*mm, 38*mm, 38*mm]))

    # ---------------- pages suivantes : les tableaux de paramètres
    f.append(PageBreak())
    for cat in ("Positionnels", "Angulaires", "Temporels", "Vitesses"):
        groupe = [l for l in lignes if l[0] == cat]
        if not groupe: continue
        f.append(Paragraph(f"Paramètres {cat.lower()}", S["h2"]))
        corps = [[l[1], l[2], l[3], l[4], l[5], l[7]] for l in groupe]
        f.append(_tableau(["PARAMÈTRE", "INSTANT", "MESURÉ", "RÉFÉRENCE TOP 100 ATP", "VERDICT", "FIAB."],
                          corps, [52*mm, 22*mm, 30*mm, 36*mm, 28*mm, 10*mm],
                          couleurs_verdict=[l[6] for l in groupe]))

    # ---------------- dernière page : bilan et pistes
    f.append(PageBreak())
    f.append(Paragraph("Bilan", S["h2"]))
    def liste(titre, items, couleur):
        bloc = [Paragraph(f"<b>{titre} ({len(items)})</b>", S["h3"])]
        if not items: bloc.append(Paragraph("Aucun.", S["cell"]))
        for l in items:
            bloc.append(Paragraph(f"• {l[1]} : {l[3]}", S["cell"]))
        t = Table([[x] for x in bloc], colWidths=[84*mm])
        t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 1),
                               ("BOTTOMPADDING", (0, 0), (-1, -1), 1),
                               ("TEXTCOLOR", (0, 0), (0, 0), couleur)]))
        return t
    g = Table([[liste("CONFORME", conformes, OK), liste("HORS RÉFÉRENCE", travailler, ALERTE)],
               [liste("NON ÉVALUABLE", nonev, GRIS), ""]], colWidths=[88*mm, 88*mm])
    g.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                           ("BOTTOMPADDING", (0, 0), (-1, -1), 10)]))
    f.append(g)

    pistes = []
    for n, l in enumerate(travailler, start=1):
        p = PISTES.get(l[1])
        if not p: continue
        pistes.append([str(n), f"{l[1]} : {l[3]}", p[0], p[1], p[2]])
    f.append(Paragraph("Pistes de travail", S["h2"]))
    if pistes:
        f.append(_tableau(["#", "CONSTAT", "PISTE", "EXERCICE", "RÉUSSI SI"], pistes,
                          [7*mm, 44*mm, 44*mm, 44*mm, 39*mm]))
    else:
        f.append(Paragraph("Aucun paramètre exploitable n'est hors référence sur ce service.", S["corps"]))
    f.append(Spacer(1, 8))
    f.append(Paragraph(
        "Ce bilan compare un service filmé par une seule caméra non calibrée à des références "
        "établies par capture 3D. Les écarts d'échelle (± 10 à 15 %) et la mesure dans le plan de "
        "l'image en font un outil de suivi du joueur par rapport à lui-même, pas une mesure absolue. "
        "Les paramètres notés C ne doivent pas être utilisés seuls.", S["petit"]))

    doc.build(f)
    return sortie
