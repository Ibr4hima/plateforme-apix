# Commerce extérieur du Sénégal — Note d'Analyse du Commerce Extérieur
# (NACE, ANSD, rapport annuel). Principaux produits exportés/importés en
# valeur (millions FCFA) et poids net (tonnes), extraits des annexes des
# éditions 2019 à 2025 (CSV vérifiés dans backend/scripts/nace).
#
# Chaque édition N couvre les années N-4..N : les fenêtres se chevauchent
# et une année peut être révisée d'une édition à l'autre. À la lecture,
# chaque année est résolue avec l'édition la plus récente qui la couvre,
# puis les libellés sont ramenés à la nomenclature la plus récente via
# une table d'alias (renommages et regroupements vérifiés, cf. README).
import csv
import hashlib
import json
import time
from collections import defaultdict

from fastapi import APIRouter, Depends, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import require_admin_write
from app.core.database import get_db
from app.models.nace import (
    NacePrincipalProduit, NaceProduitRegroupe, NaceGroupeUtilisation, NaceChapitre,
    NaceContinent, NaceRegion, NacePays,
)
from app.models.shared import RefPays, RefGroupement, RefPaysGroupement
from app.services.nace_import import DOSSIER_CSV, importer_csv

router = APIRouter(prefix="/nace", tags=["nace"])

# Écritures : l'import se rattache à la page d'administration « Données
# Statistiques », dont ce sont les données (commerce extérieur). Aucun écran
# ne l'appelle ; le déploiement importe par scripts/nace/importer.py.
_ECRITURE = require_admin_write("statistiques")


# Renommages / regroupements entre éditions (cf. backend/scripts/nace/README.md).
# Appliqués à la lecture uniquement — la base garde les libellés d'origine.
ALIAS = {
    "export": {
        "Or non monétaire": "Or industriel",                     # éd. 2019
        "Produits de la pêche": "Produits halieutiques",         # éd. 2019
        "Ciment": "Ciment hydraulique",                          # éd. 2019
        "Titane": "Titane et zircon",                            # éd. 2019 (fusion)
        "Zirconium": "Titane et zircon",                         # éd. 2019 (fusion)
        "Produits pétroliers": "Autres produits pétroliers",     # éd. ≤ 2023
    },
    "import": {
        "Matières plastiques artificielles": "Matières plastiques et artificielles",   # éd. 2020
        "Métaux et ouvrages en métaux": "Métaux communs et ouvrages en métaux communs",  # éd. 2020
        "Riz": "Produits céréaliers",                            # éd. 2022 (fusion)
        "Blé": "Produits céréaliers",                            # éd. 2022 (fusion)
        "Maïs": "Produits céréaliers",                           # éd. 2022 (fusion)
        "Autres céréales": "Produits céréaliers",                # éd. 2022 (fusion)
    },
}


# Les 12 régions dans l'ordre du rapport (Europe → Océanie, « Divers » en
# fin) : l'ordre alphabétique n'a pas de sens pour une nomenclature
# géographique, la lecture le restitue donc explicitement. Les libellés sont
# ceux que scripts/nace/extraire_pays.py rend stables d'une édition à
# l'autre, le rapport renommant ses régions au fil des ans (« Communauté »
# puis « Union » européenne, « Afrique de l'Ouest » puis « occidentale ») et
# ayant fusionné « Continent australien » dans « Océanie » après 2019.
REGIONS_ORDRE = [
    "Union européenne", "Autres pays d'Europe",
    "Afrique centrale", "Afrique du Nord", "Afrique occidentale",
    "Afrique orientale et du Sud",
    "Amérique du Nord", "Amérique centrale et du Sud",
    "Asie occidentale", "Autres pays d'Asie",
    "Océanie", "Divers",
]

# Rattachement des 12 régions aux 6 continents de la famille nace_continents,
# ce qui permet à la lecture de naviguer d'une granularité à l'autre
# (continent → région → pays). « Divers » — le groupe résiduel du rapport,
# nommé « NCA » côté import — est un continent à lui seul dans cette
# nomenclature de l'ANSD. Même table que scripts/nace/verifier_pays.py, qui
# s'en sert pour le contrôle inter-familles.
REGION_CONTINENT = {
    "Union européenne": "Europe", "Autres pays d'Europe": "Europe",
    "Afrique centrale": "Afrique", "Afrique du Nord": "Afrique",
    "Afrique occidentale": "Afrique", "Afrique orientale et du Sud": "Afrique",
    "Amérique du Nord": "Amérique", "Amérique centrale et du Sud": "Amérique",
    "Asie occidentale": "Asie", "Autres pays d'Asie": "Asie",
    "Océanie": "Océanie", "Divers": "Divers",
}

# Partenaires hors référentiel, regroupés à la lecture sous ce libellé —
# au sein de LEUR région, ce qui préserve l'égalité entre la somme des
# pays et le sous-total imprimé de la région.
AUTRES_PAYS = "Autres pays"


def _poids_manquants() -> dict[int, set]:
    """{édition: {(pays, sens, année)}} des poids que le rapport NE DONNE PAS.

    Déclarés dans edition_XXXX_poids_manquants.csv. Aucune édition n'en
    déclare aujourd'hui : l'édition 2025 l'a fait pour ses poids export 2025
    jusqu'à ce que l'ANSD transmette le tableau 32 complet. Une case poids
    vide non déclarée reste un « - » du rapport, c'est-à-dire une absence de
    flux : c'est ce fichier qui distingue « inconnu » de « nul ».
    """
    out: dict[int, set] = {}
    for fic in DOSSIER_CSV.glob("edition_[0-9][0-9][0-9][0-9]_poids_manquants.csv"):
        ed = int(fic.name[8:12])
        out[ed] = {(r["pays"], r["sens"], int(r["annee"])) for r in csv.DictReader(open(fic, encoding="utf-8"))}
    return out


@router.post("/importer")
async def importer_nace(
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(_ECRITURE),
):
    rapport = await importer_csv(db)
    # Les lectures mises en cache reflètent l'état d'avant l'import : purge.
    # Ne couvre que le processus courant — l'import de déploiement tourne dans
    # le sien, c'est le TTL du cache qui prend le relais (cf. _CACHE_TTL).
    _vider_cache_nace()
    return rapport


# Résolution commune : pour chaque (sens, année), l'édition la plus récente
# qui couvre l'année ; libellés ramenés à la nomenclature courante via
# `alias` (les lignes fusionnées — Titane+Zirconium, Riz/Blé/Maïs… — sont
# sommées).
def _resoudre(rows, alias: dict, col: str = "produit") -> dict:
    if not rows:
        return {"disponible": False, "annees": [], "editions": [], "donnees": {"export": [], "import": []}}

    # Édition retenue par (sens, année)
    retenue: dict = {}
    for r in rows:
        cle = (r.sens, r.annee)
        if r.edition > retenue.get(cle, 0):
            retenue[cle] = r.edition

    # Agrégat par (sens, année, libellé canonique)
    agreg: dict = defaultdict(lambda: {"valeur": 0.0, "poids": 0.0, "v": False, "p": False})
    for r in rows:
        if retenue[(r.sens, r.annee)] != r.edition:
            continue
        brut = getattr(r, col)
        produit = alias.get(r.sens, {}).get(brut, brut)
        a = agreg[(r.sens, r.annee, produit)]
        if r.valeur is not None:
            a["valeur"] += float(r.valeur); a["v"] = True
        if r.poids is not None:
            a["poids"] += float(r.poids); a["p"] = True

    donnees: dict = {"export": [], "import": []}
    for (sens, annee, produit), a in sorted(agreg.items(), key=lambda x: (x[0][1], x[0][2])):
        donnees[sens].append({
            col: produit, "annee": annee,
            "valeur": a["valeur"] if a["v"] else None,
            "poids": a["poids"] if a["p"] else None,
            "edition": retenue[(sens, annee)],
        })
    annees = sorted({annee for (_, annee) in retenue})
    return {
        "disponible": True,
        "annees": annees,
        "editions": sorted({r.edition for r in rows}),
        "donnees": donnees,
    }


# ── Cache mémoire des lectures ────────────────────────────────────────────────
# Les familles NACE ne changent qu'à l'import : entre deux déploiements, chaque
# réponse est rigoureusement la même. Sans cache, chaque visiteur relisait la
# table entière (11 000 lignes pour les pays) et rejouait la résolution
# d'éditions en Python.
#
# Chaque entrée est servie depuis la mémoire avec un ETag — l'empreinte du
# contenu, stable d'un redémarrage à l'autre puisque calculée sur les données —
# si bien qu'un navigateur qui possède déjà la réponse reçoit un 304 nu au lieu
# de la retélécharger.
#
# L'invalidation est double, et le TTL n'est pas un luxe : l'import de
# déploiement s'exécute dans un AUTRE processus (scripts/nace/importer.py, via
# docker compose exec), où vider le dictionnaire du serveur est impossible.
# La route POST /importer (`importer_nace`) purge donc le cache après
# l'import, et le TTL couvre le chemin CLI — au pire, dix minutes de données
# de la version précédente juste après un déploiement.
_CACHE_TTL = 600
# nom → (réponse JSON prête à envoyer, ETag, instant du calcul). La réponse est
# gardée mise en forme : la refaire à chaque appel coûtait encore 60 ms pour
# les pays (600 Ko de JSON).
_cache_nace: dict[str, tuple[bytes, str, float]] = {}


def _vider_cache_nace() -> None:
    _cache_nace.clear()


async def _reponse_en_cache(nom: str, request: Request, response: Response, calcul):
    entree = _cache_nace.get(nom)
    if entree is None or time.monotonic() - entree[2] > _CACHE_TTL:
        payload = await calcul()
        etag = 'W/"' + hashlib.md5(
            json.dumps(payload, sort_keys=True, default=str).encode()
        ).hexdigest() + '"'
        corps = JSONResponse(content=jsonable_encoder(payload)).body
        entree = (corps, etag, time.monotonic())
        _cache_nace[nom] = entree
    corps, etag, _ = entree
    # `private` : la plateforme est servie derrière une authentification, seuls
    # les navigateurs gardent la réponse. Passé max-age, ils revalident par
    # ETag et repartent avec un 304 sans corps.
    entetes = {"Cache-Control": "private, max-age=300, stale-while-revalidate=3600", "ETag": etag}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=entetes)
    return Response(content=corps, media_type="application/json", headers=entetes)


# ── GET /nace/principaux-produits ─────────────────────────────────────────────
@router.get("/principaux-produits")
async def principaux_produits(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    async def calcul():
        res = await db.execute(select(NacePrincipalProduit))
        return _resoudre(res.scalars().all(), ALIAS)
    return await _reponse_en_cache("principaux", request, response, calcul)


# ── GET /nace/produits-regroupes ──────────────────────────────────────────────
# Nomenclature fine (30–31 postes export, 56 import) — libellés stables
# d'une édition à l'autre (normalisés à l'extraction), aucun alias requis.
@router.get("/produits-regroupes")
async def produits_regroupes(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    async def calcul():
        res = await db.execute(select(NaceProduitRegroupe))
        return _resoudre(res.scalars().all(), {})
    return await _reponse_en_cache("regroupes", request, response, calcul)


# ── GET /nace/groupes-utilisation ─────────────────────────────────────────────
# 9 groupes exhaustifs par sens : leur somme est le total du commerce
# extérieur (aucune ligne « Autres »). Libellés stables entre éditions.
@router.get("/groupes-utilisation")
async def groupes_utilisation(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    async def calcul():
        res = await db.execute(select(NaceGroupeUtilisation))
        return _resoudre(res.scalars().all(), {}, col="groupe")
    return await _reponse_en_cache("groupes", request, response, calcul)


# ── GET /nace/chapitres ───────────────────────────────────────────────────────
# Nomenclature du Système Harmonisé (jusqu'à 97 chapitres par sens),
# exhaustive elle aussi. Libellés stables entre éditions.
@router.get("/chapitres")
async def chapitres(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    async def calcul():
        res = await db.execute(select(NaceChapitre))
        return _resoudre(res.scalars().all(), {}, col="chapitre")
    return await _reponse_en_cache("chapitres", request, response, calcul)


# ── GET /nace/continents ──────────────────────────────────────────────────────
# Europe, Afrique, Amérique, Asie, Océanie et Divers — exhaustifs (leur
# somme est le total du commerce extérieur). Les découpages qui varient
# d'une édition à l'autre (Australie séparée de l'Océanie, par exemple)
# sont déjà ramenés au libellé canonique à l'extraction ; la résolution
# somme les lignes qui le partagent.
@router.get("/continents")
async def continents(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    async def calcul():
        res = await db.execute(select(NaceContinent))
        return _resoudre(res.scalars().all(), {}, col="continent")
    return await _reponse_en_cache("continents", request, response, calcul)


# ── GET /nace/regions ─────────────────────────────────────────────────────────
# Les 12 sous-totaux régionaux tels qu'imprimés (tableaux 34–37). Ils sont
# exhaustifs : leur somme est le total du commerce extérieur.
@router.get("/regions")
async def regions(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    async def calcul():
        res = await db.execute(select(NaceRegion))
        reponse = _resoudre(res.scalars().all(), {}, col="region")
        reponse["ordre"] = REGIONS_ORDRE
        reponse["continents"] = REGION_CONTINENT
        return reponse
    return await _reponse_en_cache("regions", request, response, calcul)


# ── GET /nace/groupements ─────────────────────────────────────────────────────
# Groupements économiques proposés en lecture du commerce extérieur, avec la
# liste de leurs membres. La composition n'est pas écrite ici : elle vient de
# ref_groupements / ref_pays_groupements, le référentiel que l'administration
# tient déjà et qu'emploient les autres modules. Une adhésion corrigée là-bas
# se répercute donc ici sans toucher au code.
#
# Un groupement absent du référentiel, ou sans membre, n'est pas renvoyé :
# l'interface n'offre que les bascules qui donneront un classement.
GROUPEMENTS_NACE = ["CEDEAO", "UEMOA"]


@router.get("/groupements")
async def groupements(db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(RefGroupement.code, RefGroupement.nom_fr, RefPays.code_iso2)
        .join(RefPaysGroupement, RefPaysGroupement.groupement_id == RefGroupement.id)
        .join(RefPays, RefPays.id == RefPaysGroupement.pays_id)
        .where(RefGroupement.code.in_(GROUPEMENTS_NACE))
    )
    membres: dict = defaultdict(list)
    noms: dict = {}
    for code, nom_fr, iso2 in res.all():
        noms[code] = nom_fr
        # Le rapprochement des lignes NACE se fait sur le code ISO : un membre
        # qui n'en porte pas dans le référentiel ne pourrait pas être retrouvé.
        if iso2:
            membres[code].append(iso2)
    return [
        {"code": c, "nom_fr": noms[c], "membres": sorted(membres[c])}
        for c in GROUPEMENTS_NACE if membres.get(c)
    ]


# ── GET /nace/pays ────────────────────────────────────────────────────────────
# Détail par pays partenaire. Les partenaires hors référentiel (DOM-TOM,
# RAS chinoises, entités disparues, pseudo-partenaire « Divers »/« NCA »)
# sont regroupés sous « Autres pays » DE LEUR RÉGION : la somme des pays
# d'une région reste ainsi exactement égale à son sous-total imprimé, et
# aucune donnée du rapport n'est perdue. Le corps est isolé dans
# `_pays_resolus` car le rapport d'analyse s'en sert aussi.
@router.get("/pays")
async def pays(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    async def calcul():
        return await _pays_resolus(db)
    return await _reponse_en_cache("pays", request, response, calcul)


# ── GET /nace/partenaires — les premiers partenaires de chaque année ──────────
# Du détail par pays (600 Ko), le tableau de bord ne montre que les sept
# premiers partenaires de l'année choisie, et le premier suivi sur l'année
# d'avant : il le téléchargeait pourtant en entier pour le calculer lui-même.
# Le calcul se fait désormais ici, avec sa règle (comPartenaires, page du
# tableau de bord) : par sens et par année, les pays sommés sur leurs régions
# (dans l'ordre du détail), « Autres pays » écarté — ce n'est pas un pays —,
# valeurs nulles écartées, du plus grand au plus petit (à égalité, dans
# l'ordre du détail).
PREMIERS_PARTENAIRES = 7


def _premiers_partenaires(detail: dict) -> dict:
    if not detail.get("disponible"):
        return {"disponible": False, "annees": [], "donnees": {"export": {}, "import": {}}}
    donnees: dict = {"export": {}, "import": {}}
    for sens in ("export", "import"):
        par_annee: dict = {}
        for r in detail["donnees"][sens]:
            if r["pays"] == AUTRES_PAYS:
                continue
            pays = par_annee.setdefault(r["annee"], {})
            e = pays.get(r["pays"])
            if e is None:
                e = pays[r["pays"]] = {"nom": r["pays"], "valeur": 0, "iso2": r["code_iso2"]}
            e["valeur"] += r["valeur"] or 0
        classes = {annee: sorted((e for e in pays.values() if e["valeur"] > 0), key=lambda e: -e["valeur"])
                   for annee, pays in par_annee.items()}
        for annee, liste in classes.items():
            premier = liste[0] if liste else None
            # Le premier de l'année, suivi PAR SON NOM sur l'année d'avant
            avant = next((e for e in classes.get(annee - 1, []) if e["nom"] == premier["nom"]), None) \
                if premier else None
            donnees[sens][annee] = {"premiers": liste[:PREMIERS_PARTENAIRES], "premier_annee_precedente": avant}
    return {"disponible": True, "annees": detail["annees"], "donnees": donnees}


@router.get("/partenaires")
async def partenaires(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    async def calcul():
        return _premiers_partenaires(await _pays_resolus(db))
    return await _reponse_en_cache("partenaires", request, response, calcul)


async def _pays_resolus(db: AsyncSession) -> dict:
    res = await db.execute(
        select(NacePays, RefPays.nom_fr, RefPays.code_iso2)
        .outerjoin(RefPays, NacePays.ref_pays_id == RefPays.id))
    lignes = res.all()
    if not lignes:
        return {"disponible": False, "annees": [], "editions": [], "ordre": REGIONS_ORDRE,
                "donnees": {"export": [], "import": []}}

    # Édition retenue par (sens, année) : la plus récente qui couvre l'année.
    retenue: dict = {}
    for r, _, _ in lignes:
        cle = (r.sens, r.annee)
        if r.edition > retenue.get(cle, 0):
            retenue[cle] = r.edition

    agreg: dict = defaultdict(lambda: {"valeur": 0.0, "poids": 0.0, "v": False,
                                       "p": False, "iso2": None, "membres": 0, "pm": False})
    manquants = _poids_manquants()
    incomplets: dict = defaultdict(set)
    for r, nom_fr, iso2 in lignes:
        if retenue[(r.sens, r.annee)] != r.edition:
            continue
        nom = nom_fr or AUTRES_PAYS
        a = agreg[(r.sens, r.annee, r.region, nom)]
        a["membres"] += 1
        if (r.pays, r.sens, r.annee) in manquants.get(r.edition, ()):
            a["pm"] = True
            incomplets[r.sens].add(r.annee)
        if nom_fr:
            a["iso2"] = iso2
        if r.valeur is not None:
            a["valeur"] += float(r.valeur); a["v"] = True
        if r.poids is not None:
            a["poids"] += float(r.poids); a["p"] = True

    rang = {nom: i for i, nom in enumerate(REGIONS_ORDRE)}
    donnees: dict = {"export": [], "import": []}
    for cle in sorted(agreg, key=lambda k: (k[1], rang.get(k[2], 99),
                                            k[3] == AUTRES_PAYS, k[3])):
        sens, annee, region, nom = cle
        a = agreg[cle]
        donnees[sens].append({
            "pays": nom, "code_iso2": a["iso2"], "region": region, "annee": annee,
            "valeur": a["valeur"] if a["v"] else None,
            "poids": a["poids"] if a["p"] else None,
            # Nombre de libellés du rapport agrégés : > 1 pour « Autres pays »
            # et pour les pays que plusieurs graphies désignent (Yémen).
            "libelles": a["membres"],
            "edition": retenue[(sens, annee)],
            # Poids inconnu (non publié par le rapport), et non nul : l'écran
            # ne doit pas le lire comme une absence de flux.
            "poids_manquant": a["pm"],
        })
    return {
        "disponible": True,
        "annees": sorted({annee for (_, annee) in retenue}),
        "editions": sorted({r.edition for r, _, _ in lignes}),
        "ordre": REGIONS_ORDRE,
        "continents": REGION_CONTINENT,
        # Années dont le POIDS par pays est incomplet, par sens : l'écran y
        # grise la mesure « Volume » des vues par pays (valeurs complètes).
        "poids_incomplets": {s: sorted(a) for s, a in incomplets.items()},
        "donnees": donnees,
    }
