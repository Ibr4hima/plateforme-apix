"""La fiche pays en PDF — tout ce qu'il faut avoir sous la main en mission.

LES MÊMES DONNÉES QUE LA PAGE. Le document lit les services que la Fiche Pays
appelle (indicateurs comparés, IDE, échanges bilatéraux, relevé fDi), par les
mêmes fonctions : un chiffre du PDF est celui de l'écran, arrondi de la même
façon (format_fr). Les routes servies de la mémoire (`en_cache`) sont lues par
`__wrapped__`, sans leur enveloppe HTTP.

TROIS TEMPS, SÉPARÉS POUR ÊTRE VÉRIFIABLES :
  · `lire` interroge la base ;
  · `composer` met tout en forme — une fonction pure, testée sans base ;
  · `rendre` compose le PDF avec Typst, d'après le gabarit de la charte
    (gabarits/fiche-pays.typ), qui ne calcule rien.

Typst plutôt qu'un dessin au point près (pdfkit, ReportLab) : un vrai moteur
de composition — coupure des mots à la française, chiffres alignés, titres
jamais seuls en bas de page, en-têtes de tableaux répétés d'une page à
l'autre, PDF balisé pour la lecture d'écran — installé par pip, sans
dépendance système.
"""
from __future__ import annotations

import json
import math
from datetime import date, datetime, timezone
from pathlib import Path

from app.documents import format_fr as f

DOSSIER = Path(__file__).parent
GABARIT = DOSSIER / "gabarits" / "fiche-pays.typ"
POLICES = DOSSIER / "ressources" / "polices"
DRAPEAUX = DOSSIER / "ressources" / "drapeaux"

SENEGAL = "SEN"
CAT_IDE = "Investissements directs étrangers"
LIGNES_IDE = (
    ("flux", "entrant", "Flux entrants"),
    ("flux", "sortant", "Flux sortants"),
    ("stock", "entrant", "Stock entrant"),
    ("stock", "sortant", "Stock sortant"),
)
# Comme sur la page : la croissance du PIB, taux d'une seule année, n'est pas
# comparée ici ; la superficie n'a pas de millésime.
EXCLUS = {"croissance_pib"}
SANS_ANNEE = {"superficie"}

PRODUITS_PAR_SENS = 8
# Le relevé fDi : la fiche cite les plus récents, la plateforme garde le reste.
PROJETS_MONTRES = 10
SIGNAUX_MONTRES = 5
ANNEES_RECENTES = 6
# La hauteur du graphique du gabarit, en points, et l'écart minimal entre les
# deux étiquettes de fin de courbe.
HAUTEUR_COURBE = 150.0
ECART_ETIQUETTES = 10.0

CONTACTS = (
    "52-54, rue Mohamed V · BP 430 - CP 18524 Dakar, Sénégal",
    "Tél. (+221) 33 849 05 55",
    "infos@apix.sn",
    "www.investinsenegal.sn",
)


# ─── Lecture ─────────────────────────────────────────────────────────────────

async def lire(db, a: int, b: int) -> dict:
    """Les réponses des services de la Fiche Pays pour le duo (a, b)."""
    from sqlalchemy import text

    from app.api.routes.fdi_fiche_pays import fdi_fiche_pays
    from app.api.routes.statistiques import commerce_bilateral, comparaison, ide_flux

    duo = f"{a},{b}"
    brut = {
        "comparaison": await comparaison.__wrapped__(pays=duo, annee=None, db=db),
        "flux": await ide_flux(pays=duo, indicateur="flux", db=db),
        "stock": await ide_flux(pays=duo, indicateur="stock", db=db),
        "bilateral": await commerce_bilateral.__wrapped__(db=db, pays_a=a, pays_b=b),
        "fdi": None,
    }
    sen = (await db.execute(text("SELECT id FROM ref_pays WHERE code_iso3 = :c"), {"c": SENEGAL})).scalar()
    if sen in (a, b):
        brut["fdi"] = await fdi_fiche_pays(partenaire_id=b if sen == a else a, db=db)
    brut["senegal_id"] = sen
    return brut


# ─── Mise en forme ───────────────────────────────────────────────────────────

def _drapeau(iso2: str | None) -> str | None:
    if not iso2:
        return None
    nom = f"{iso2.strip().lower()}.svg"
    return f"/ressources/drapeaux/{nom}" if (DRAPEAUX / nom).is_file() else None


def _statut_accord(ac: dict, jour: date) -> str | None:
    """Le statut d'un accord à la date du jour, comme sur la page Accords."""
    j = jour.isoformat()
    if ac.get("date_expiration") and ac["date_expiration"] < j:
        return "expire"
    if ac.get("date_entree_vigueur") and ac["date_entree_vigueur"] <= j:
        return "en_vigueur"
    if ac.get("date_signature") and ac["date_signature"] <= j:
        return "signe"
    return None


LIBELLES_STATUT = {"en_vigueur": "En vigueur", "signe": "Signé", "expire": "Expiré"}


def _accords(accords: list[dict], duo: str, jour: date) -> list[dict]:
    sortie = []
    for ac in accords:
        tbi = (ac.get("type_accord") or "tbi") == "tbi"
        statut = _statut_accord(ac, jour)
        details = []
        if not tbi:
            details.append("Traité international")
        if ac.get("date_signature"):
            details.append(f"Signé le {f.date_longue(ac['date_signature'])}")
        if ac.get("date_entree_vigueur") and statut != "signe":
            details.append(f"En vigueur depuis le {f.date_longue(ac['date_entree_vigueur'])}")
        if ac.get("date_expiration") and statut == "expire":
            details.append(f"Expiré le {f.date_longue(ac['date_expiration'])}")
        if ac.get("reference"):
            details.append(f"Réf. {ac['reference']}")
        sortie.append({
            "titre": f"Traité bilatéral d'investissement · {duo}" if tbi else (ac.get("titre") or "Traité"),
            "statut": statut or "",
            "statut_libelle": LIBELLES_STATUT.get(statut),
            "details": " · ".join(details),
        })
    return sortie


def _cellule(c: dict | None, unite: str, code: str) -> dict:
    """Une valeur du tableau comparatif, en deux morceaux : le tableau aligne
    les nombres d'un côté, les unités de l'autre."""
    nombre, unite_ = f.selon_unite_parties((c or {}).get("valeur"), unite, code)
    return {"nombre": nombre, "unite": unite_}


def _annee(ca: dict | None, cb: dict | None, code: str) -> str:
    """Le millésime d'une ligne, écrit une fois : « 2024 » ; « 2023 · 2024 »
    quand les deux pays n'en sont pas au même (dans l'ordre des colonnes) ;
    rien pour une grandeur qui ne bouge pas (la superficie)."""
    if code in SANS_ANNEE:
        return ""
    annees = [c.get("annee") if c and c.get("valeur") is not None else None for c in (ca, cb)]
    connues = [a for a in annees if a]
    if not connues:
        return ""
    if len(connues) == 2 and connues[0] != connues[1]:
        return f"{connues[0]} · {connues[1]}"
    return str(connues[0])


def _indicateurs(comp: dict, flux: dict, stock: dict, ids: tuple[int, int]) -> list[dict]:
    """Le tableau comparatif, rubrique par rubrique — l'IDE en tête, comme sur la page."""
    lignes = [{"code": f"__ide_{i}_{d}", "libelle": lib, "unite": "USD", "categorie": CAT_IDE,
               "cellules": [((flux if i == "flux" else stock).get(str(p)) or {}).get(d) for p in ids]}
              for i, d, lib in LIGNES_IDE]
    valeurs = comp.get("valeurs") or {}
    for ind in comp.get("indicateurs") or []:
        if ind["code"] in EXCLUS:
            continue
        lignes.append({**ind, "cellules": [(valeurs.get(str(p)) or {}).get(ind["code"]) for p in ids]})

    rubriques: dict[str, list] = {}
    for l in lignes:
        ca, cb = l["cellules"]
        rubriques.setdefault(l.get("categorie") or "Autres", []).append({
            "libelle": l["libelle"],
            "a": _cellule(ca, l["unite"], l["code"]),
            "b": _cellule(cb, l["unite"], l["code"]),
            "annee": _annee(ca, cb, l["code"]),
        })
    return [{"nom": nom, "lignes": ls} for nom, ls in rubriques.items()]


def _pas_rond(brut: float) -> float:
    """Le pas de graduation « rond » (1, 2, 2,5 ou 5 × 10ⁿ) le plus proche au-dessus."""
    if brut <= 0:
        return 1.0
    e = 10 ** math.floor(math.log10(brut))
    for m in (1, 2, 2.5, 5, 10):
        if m * e >= brut:
            return m * e
    return 10 * e


def _courbe(par_annee: list[dict]) -> dict | None:
    serie = [p for p in par_annee if p.get("annee") is not None]
    if len(serie) < 2:
        return None
    annees = [int(p["annee"]) for p in serie]
    a0, a1 = min(annees), max(annees)
    haut = max(max(p["a_vers_b"] or 0, p["b_vers_a"] or 0) for p in serie)
    pas = _pas_rond(haut / 4 if haut > 0 else 1)
    sommet = pas * max(1, math.ceil(haut / pas - 1e-9))
    y = lambda v: (v or 0) / sommet
    x = [(an - a0) / (a1 - a0) for an in annees]

    etendue = a1 - a0
    saut = 1 if etendue <= 8 else 2 if etendue <= 16 else 4 if etendue <= 32 else 5
    reperes = list(range(a0, a1 + 1, saut))
    if reperes[-1] != a1:
        if a1 - reperes[-1] < saut / 2 and len(reperes) > 1:
            reperes[-1] = a1
        else:
            reperes.append(a1)

    # Les étiquettes de fin : la valeur de la dernière année, au bout de sa
    # courbe ; deux valeurs trop proches s'écartent juste assez pour se lire.
    fins = [{"y": y(serie[-1][cle]), "texte": f.usd(serie[-1][cle] or 0)} for cle in ("a_vers_b", "b_vers_a")]
    ecart = ECART_ETIQUETTES / HAUTEUR_COURBE
    if abs(fins[0]["y"] - fins[1]["y"]) < ecart:
        milieu = (fins[0]["y"] + fins[1]["y"]) / 2
        haut_premier = fins[0]["y"] >= fins[1]["y"]
        fins[0]["y"] = milieu + (ecart / 2 if haut_premier else -ecart / 2)
        fins[1]["y"] = milieu - (ecart / 2 if haut_premier else -ecart / 2)
    return {
        "x": x,
        "ab": [y(p["a_vers_b"]) for p in serie],
        "ba": [y(p["b_vers_a"]) for p in serie],
        "graduations": [{"y": k * pas / sommet, "texte": f.compact(k * pas) if k else "0"}
                        for k in range(0, int(round(sommet / pas)) + 1)],
        "abscisses": [{"x": (an - a0) / (a1 - a0), "texte": str(an)} for an in reperes],
        "fins": fins,
    }


def _part(valeur: float, total: float) -> str:
    """Une part du total, en pour cent sans le signe (l'intitulé le porte) :
    « 34,0 » ; « < 0,1 » pour une part qui s'arrondirait à zéro."""
    if total <= 0:
        return "–"
    p = valeur / total * 100
    return f"<{f.INSECABLE}0,1" if 0 < p < 0.05 else f.nombre(p, 1, 1)


def _composition(ressources: list[dict], total: float) -> dict:
    """Ce qu'un pays vend à l'autre, en tableau : les principaux produits, le
    reste en une ligne, puis le total ; montants en millions de dollars et
    parts en pour cent, les unités dans les intitulés."""
    lignes = sorted(ressources or [], key=lambda r: r.get("valeur") or 0, reverse=True)
    vues, reste = lignes[:PRODUITS_PAR_SENS], lignes[PRODUITS_PAR_SENS:]

    def nom(r):
        n = (r.get("ressource") or "–").strip()
        return n if len(n) <= 70 else n[:68].rstrip(" ,;–-") + "…"

    sortie = {
        "total": _millions(total),
        "lignes": [{"ressource": nom(r), "montant": _millions(r["valeur"]), "part": _part(r["valeur"], total)}
                   for r in vues],
        "reste": None,
    }
    if reste:
        somme = sum(r.get("valeur") or 0 for r in reste)
        n = len(reste)
        sortie["reste"] = {"libelle": f"{n} autre{'s' if n > 1 else ''} produit{'s' if n > 1 else ''}",
                           "montant": _millions(somme), "part": _part(somme, total)}
    return sortie


def _millions(v: float | None) -> str:
    """Un montant en dollars, écrit en millions sans unité (« 1 040 », « 0,64 ») :
    pour une colonne dont l'intitulé porte l'unité. « – » pour rien."""
    return f.nombre_sig(v / 1e6) if v else "–"


def _echanges(bilat: dict, noms: tuple[str, str]) -> dict | None:
    ab, ba = bilat.get("a_vers_b") or 0, bilat.get("b_vers_a") or 0
    if ab <= 0 and ba <= 0:
        return None
    periode = (f"{bilat['annee_min']}–{bilat['annee_max']}" if bilat.get("annee_min") and bilat.get("annee_max")
               and bilat["annee_min"] != bilat["annee_max"] else str(bilat.get("annee_min") or ""))

    def sens(v, dependance):
        note = f"Part de marché : {f.pourcentage(dependance)}" if dependance else "Exportations cumulées"
        return {"montant": f.usd(v), "note": note}

    diff = ab - ba
    if diff == 0:
        balance = {"montant": "Équilibrée", "faveur": None, "texte": "Échanges à parts égales"}
    else:
        g, p = (0, 1) if diff > 0 else (1, 0)
        balance = {"montant": f"+{f.usd(abs(diff))}", "faveur": g,
                   "texte": f"Excédent : {noms[g]}\nDéficit : {noms[p]}"}

    serie = [p for p in (bilat.get("par_annee") or []) if p.get("annee") is not None]
    recentes = None
    if serie:
        # En millions de dollars, l'unité écrite une fois dans l'intitulé : la
        # rangée se lit comme une suite de nombres, alignés d'une année à l'autre.
        dernieres = serie[-ANNEES_RECENTES:]
        recentes = {"annees": [str(p["annee"]) for p in dernieres],
                    "ab": [_millions(p["a_vers_b"]) for p in dernieres],
                    "ba": [_millions(p["b_vers_a"]) for p in dernieres]}

    compo = None
    if bilat.get("a_vers_b_ressources") or bilat.get("b_vers_a_ressources"):
        compo = {"ab": _composition(bilat.get("a_vers_b_ressources"), ab),
                 "ba": _composition(bilat.get("b_vers_a_ressources"), ba)}
    return {
        "periode": periode,
        "ab": sens(ab, bilat.get("a_vers_b_dependance")),
        "ba": sens(ba, bilat.get("b_vers_a_dependance")),
        "balance": balance,
        "courbe": _courbe(serie),
        "recentes": recentes,
        "composition": compo,
    }


def _millions_fdi(v: float | None) -> str:
    """Un montant fDi, déjà en millions de dollars, sans unité : « 27,8 », « 0,93 »."""
    return f.nombre_sig(v) if v is not None else "–"


def _date_d_annonce(ligne: dict) -> tuple[int, int]:
    """La date d'annonce d'une ligne fDi (« 2024-03 », ou l'année seule), pour
    trier : (année, mois), le mois inconnu avant les mois connus de l'année."""
    annee, _, mois = (ligne.get("periode") or "").partition("-")
    return (int(annee) if annee.isdigit() else 0, int(mois) if mois.isdigit() else 0)


def _plus_recents(lignes: list[dict], nombre: int) -> list[dict]:
    """Les `nombre` lignes les plus récentes, de la plus récente à la plus
    ancienne ; à date égale, le plus gros montant d'abord."""
    par_montant = sorted(lignes, key=lambda l: -(l.get("capex_musd") or 0))
    return sorted(par_montant, key=_date_d_annonce, reverse=True)[:nombre]


def _compte(vus: int, total: int, singulier: str, pluriel: str) -> str:
    """« les 10 plus récents sur 56 », ou « 7 projets » quand tout est montré."""
    if total > vus:
        return f"les {vus} plus récents sur {total}"
    return f"{total} {singulier if total == 1 else pluriel}"


def _fdi(fdi: dict, partenaire: str, senegal: str, origine: int, premier: int) -> list[dict]:
    """Les parties du relevé fDi : les projets annoncés au Sénégal, puis les
    signaux d'investissement, les plus récents seulement — la fiche les cite,
    la plateforme en garde la liste entière. Une partie sans ligne n'existe
    pas ; les numéros suivent ceux des parties qui précèdent."""
    projets, signaux = fdi.get("projets") or [], fdi.get("signaux") or []

    def destination(s):
        d = s.get("destinations") or []
        if not d:
            return "–"
        premiere = d[0].get("libelle") or "–"
        return premiere if len(d) == 1 else f"{premiere} (+{len(d) - 1})"

    parties = []
    # `origine` : la place du partenaire dans le duo, qui donne sa teinte.
    commun = {"partenaire": partenaire, "senegal": senegal, "origine": origine}
    if projets:
        vus = _plus_recents(projets, PROJETS_MONTRES)
        parties.append({**commun, "genre": "projets", "titre": f"Projets annoncés au {senegal}", "portee": "",
                        "compte": _compte(len(vus), len(projets), "projet", "projets"),
                        "lignes": [{"rang": i + 1, "entreprise": p.get("entreprise") or "–",
                                    "secteur": p.get("secteur") or "–", "activite": p.get("activite") or "–",
                                    "montant": _millions_fdi(p.get("capex_musd")),
                                    "emplois": f.entier(p.get("emplois")),
                                    "periode": f.periode(p.get("periode"))}
                                   for i, p in enumerate(vus)]})
    if signaux:
        vus = _plus_recents(signaux, SIGNAUX_MONTRES)
        parties.append({**commun, "genre": "signaux", "titre": "Signaux d'investissement vers l'Afrique",
                        "portee": ", Afrique de l'Ouest ou Afrique",
                        "compte": _compte(len(vus), len(signaux), "signal", "signaux"),
                        "lignes": [{"rang": i + 1, "entreprise": s.get("entreprise") or "–",
                                    "destination": destination(s),
                                    "investissement": _millions_fdi(s.get("capex_musd")),
                                    "fonds": _millions_fdi(s.get("funding_musd")),
                                    "periode": f.periode(s.get("periode"))}
                                   for i, s in enumerate(vus)]})
    for k, partie in enumerate(parties):
        partie["numero"] = f"{premier + k:02d}"
    return parties


def composer(brut: dict, jour: date) -> dict:
    """Les données du gabarit, toutes mises en forme. Fonction pure."""
    comp = brut["comparaison"]
    pays = comp.get("pays") or []
    if len(pays) < 2:
        raise ValueError("La fiche pays compare deux pays connus.")
    a, b = pays[0], pays[1]
    ids = (a["id"], b["id"])
    noms = (a["nom"], b["nom"])
    duo = f"{noms[0]} × {noms[1]}"
    bilat = brut.get("bilateral") or {}
    echanges = _echanges(bilat, noms)

    sen = brut.get("senegal_id")
    fdi = []
    if sen in ids and brut.get("fdi"):
        partenaire = noms[1] if ids[0] == sen else noms[0]
        senegal = noms[0] if ids[0] == sen else noms[1]
        fdi = _fdi(brut["fdi"], partenaire, senegal, 1 if ids[0] == sen else 0, 4 if echanges else 3)

    total = (bilat.get("a_vers_b") or 0) + (bilat.get("b_vers_a") or 0)
    periode = echanges["periode"] if echanges else ""
    if sen in ids:
        partenaire = noms[1] if ids[0] == sen else noms[0]
        senegal = noms[0] if ids[0] == sen else noms[1]
        projets = (brut.get("fdi") or {}).get("projets") or []
        signaux = (brut.get("fdi") or {}).get("signaux") or []
        capex = sum(p.get("capex_musd") or 0 for p in projets)
        emplois = sum(p.get("emplois") or 0 for p in projets)
        chiffres = [
            {"libelle": "Montant des investissements", "valeur": f.millions_usd(capex) if capex > 0 else "–",
             "note": f"{partenaire} → {senegal}"},
            {"libelle": "Signaux d'investissement", "valeur": f.entier(len(signaux)) if signaux else "–",
             "note": f"{senegal} et sa région"},
            {"libelle": "Emplois créés", "valeur": f.entier(emplois) if emplois > 0 else "–",
             "note": f"{partenaire} → {senegal}"},
            {"libelle": "Échanges bilatéraux", "valeur": f.usd(total) if total > 0 else "–",
             "note": f"Cumul {periode}" if periode else "Cumul des flux connus"},
        ]
    else:
        chiffres = [
            {"libelle": "Échanges bilatéraux", "valeur": f.usd(total) if total > 0 else "–",
             "note": f"Cumul {periode}" if periode else "Cumul des flux connus"},
            {"libelle": "Exportations", "valeur": f.usd(bilat.get("a_vers_b")) if bilat.get("a_vers_b") else "–",
             "note": f"{noms[0]} → {noms[1]}"},
            {"libelle": "Exportations", "valeur": f.usd(bilat.get("b_vers_a")) if bilat.get("b_vers_a") else "–",
             "note": f"{noms[1]} → {noms[0]}"},
            {"libelle": "Accords et traités", "valeur": f.entier(len(bilat.get("accords") or [])),
             "note": "Entre les deux pays"},
        ]

    themes = ["Indicateurs socio-économiques"]
    if echanges:
        themes.append("Échanges commerciaux")
    if fdi:
        themes.append("Investissements")

    # Une phrase par source : ce qu'elle mesure, et comment le lire.
    sources = [
        {"theme": "Investissements directs étrangers.",
         "texte": "CNUCED (UNCTADstat), flux et stocks entrants et sortants en dollars courants, dernière année publiée."},
        {"theme": "Indicateurs socio-économiques.",
         "texte": "Base statistique de la plateforme de l'APIX, dernière année disponible ; densité et PIB par "
                  "habitant calculés."},
    ]
    if echanges:
        sources.append({"theme": "Échanges commerciaux.",
                        "texte": f"Flux bilatéraux de marchandises enregistrés sur la plateforme, cumul {periode} ; "
                                 "la part de marché rapporte les exportations d'un pays vers l'autre aux importations "
                                 "totales de ce dernier."})
    if fdi:
        sources.append({"theme": "Investissements.",
                        "texte": f"fDi Markets (Financial Times), les {PROJETS_MONTRES} projets annoncés et les "
                                 f"{SIGNAUX_MONTRES} signaux d'investissement les plus récents ; montants et emplois "
                                 "publiés ou estimés par la source, en dollars courants."})
    sources.append({"theme": "Édition.",
                    "texte": f"Établi le {f.date_longue(jour)} à partir de la plateforme de l'APIX ; les chiffres "
                             "suivent les mises à jour de leurs sources."})

    return {
        "titre": f"Fiche pays – {duo}",
        "duo": duo,
        "edition": f.date_longue(jour),
        "sous_titre": " · ".join(themes),
        "a": {"nom": noms[0], "drapeau": _drapeau(a.get("code_iso2"))},
        "b": {"nom": noms[1], "drapeau": _drapeau(b.get("code_iso2"))},
        "chiffres": chiffres,
        "accords": _accords(bilat.get("accords") or [], duo, jour),
        "groupements": [g["nom"] for g in bilat.get("groupements_communs") or [] if g.get("nom")],
        "indicateurs": _indicateurs(comp, brut.get("flux") or {}, brut.get("stock") or {}, ids),
        "echanges": echanges,
        "fdi": fdi,
        "sources": sources,
        "contacts": list(CONTACTS),
    }


# ─── Composition du PDF ──────────────────────────────────────────────────────

def rendre(donnees: dict) -> bytes:
    """Le PDF, composé par Typst d'après le gabarit de la charte."""
    import typst

    compilateur = typst.Compiler(
        str(GABARIT), root=str(DOSSIER), font_paths=[str(POLICES)], ignore_system_fonts=True,
        sys_inputs={"donnees": json.dumps(donnees, ensure_ascii=False)},
    )
    return compilateur.compile(format="pdf", timestamp=datetime.now(timezone.utc).replace(microsecond=0))


def nom_de_fichier(donnees: dict) -> str:
    return f"Fiche pays {donnees['a']['nom']} - {donnees['b']['nom']}.pdf"
