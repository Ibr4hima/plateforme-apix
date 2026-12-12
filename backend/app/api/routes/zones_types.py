import os, shutil, uuid as uuid_lib
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Form
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text
from typing import Optional
from pydantic import BaseModel as PydanticBaseModel
import json as json_mod
from datetime import date as date_type

from app.core.database import get_db
from app.core.cache import en_cache
from app.core.auth import require_admin
from app.models.entreprise import (
    EntrepriseIntallee, RefSecteur, RefBranche, RefActivite,
    RefRegion, RefDepartement, RefArrondissement
)
from app.core.uploads import lire_pdf
from app.core.fichier_partiel import FichierPartiel

router = APIRouter(prefix="/zones-types", tags=["Zones ZES/ZAI/ZFI"])

UPLOAD_DIR = os.path.join(os.path.dirname(__file__), "../../../uploads/zones_types")
os.makedirs(UPLOAD_DIR, exist_ok=True)

TYPES_VALIDES = {"ZES", "ZAI", "ZFI"}

# Les colonnes que l'API lit, nommées une à une. Un « SELECT * » lisait aussi
# celles que la base garde sans usage ; et retirer une colonne change la forme
# de ses résultats, ce qui fait échouer les requêtes déjà préparées par les
# connexions ouvertes de l'API.
COLONNES_ZONE = ("id, type_zone, nom_zone, pole_id, region_id, departement_id, arrondissement_id, "
                 "description, date_creation, decret_creation, superficie, "
                 "secteur_ids, branche_ids, activite_ids")
COLONNES_FICHIER = "id, zone_id, nom, url"


# ══════════════════════════════════════════════════════════════════════════════
# HELPERS
# ══════════════════════════════════════════════════════════════════════════════

def parse_ids(s):
    try: return json_mod.loads(s) if s else []
    except: return []

def to_int_or_none(v):
    if v is None or v == "" or v == "0": return None
    try: return int(v)
    except: return None

def parse_date(s):
    if not s: return None
    try:
        d = date_type.fromisoformat(s)
        if d > date_type.today():
            raise HTTPException(422, "La date de création ne peut pas être dans le futur")
        return d
    except ValueError:
        return None


async def next_zone_id(type_zone: str, db: AsyncSession) -> str:
    """Le prochain identifiant lisible d'un type : ZES-8, ZAI-4…

    Après le plus grand numéro des identifiants « TYPE-n » déjà pris, quels
    que soient le type enregistré de la zone et son effacement logique :
    l'identifiant est la clé de la table, et un numéro repris la violait. Un
    identifiant d'une autre forme (ancien import, saisie) ne fait plus échouer
    la création. Deux créations simultanées du même type passent l'une après
    l'autre (verrou de transaction), sans tirer le même numéro."""
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('zones:' || :t))"), {"t": type_zone})
    n = (await db.execute(text("""
        SELECT COALESCE(MAX(CAST(substring(id FROM length(:t) + 2) AS integer)), 0) + 1
          FROM zones
         WHERE left(id, length(:t) + 1) = :t || '-'
           AND substring(id FROM length(:t) + 2) ~ '^[0-9]{1,9}$'"""), {"t": type_zone})).scalar()
    return f"{type_zone}-{n}"


async def get_geo_noms(zones: list, db: AsyncSession) -> dict:
    noms: dict = {}
    r_ids = {z["region_id"] for z in zones if z.get("region_id")}
    d_ids = {z["departement_id"] for z in zones if z.get("departement_id")}
    a_ids = {z["arrondissement_id"] for z in zones if z.get("arrondissement_id")}
    if r_ids:
        res = await db.execute(select(RefRegion).where(RefRegion.id.in_(r_ids)))
        for r in res.scalars(): noms[f"r_{r.id}"] = r.nom
    if d_ids:
        res = await db.execute(select(RefDepartement).where(RefDepartement.id.in_(d_ids)))
        for d in res.scalars(): noms[f"d_{d.id}"] = d.nom
    if a_ids:
        res = await db.execute(select(RefArrondissement).where(RefArrondissement.id.in_(a_ids)))
        for a in res.scalars(): noms[f"a_{a.id}"] = a.nom
    return noms


async def get_pole_noms(pole_ids: set, db: AsyncSession) -> dict:
    if not pole_ids: return {}
    from app.models.zone_types import PoleTerritoire
    res = await db.execute(
        select(PoleTerritoire).where(PoleTerritoire.id.in_(pole_ids))
    )
    return {p.id: p.pole_territoire for p in res.scalars()}


async def get_naema_noms(zones_rows: list, db: AsyncSession) -> dict:
    noms: dict = {}
    s_ids, b_ids, a_ids = set(), set(), set()
    for z in zones_rows:
        for sid in (z.get("secteur_ids") or []): s_ids.add(sid)
        for bid in (z.get("branche_ids") or []): b_ids.add(bid)
        for aid in (z.get("activite_ids") or []): a_ids.add(aid)
    if s_ids:
        res = await db.execute(select(RefSecteur).where(RefSecteur.id.in_(s_ids)))
        for s in res.scalars(): noms[f"s_{s.id}"] = s.nom
    if b_ids:
        res = await db.execute(select(RefBranche).where(RefBranche.id.in_(b_ids)))
        for b in res.scalars(): noms[f"b_{b.id}"] = b.nom
    if a_ids:
        res = await db.execute(select(RefActivite).where(RefActivite.id.in_(a_ids)))
        for a in res.scalars(): noms[f"a_{a.id}"] = a.nom
    return noms


async def enrichir_zones(rows: list, db: AsyncSession) -> list:
    """Ajoute noms géo, pôle, NAEMA et entreprises à chaque zone brute."""
    if not rows: return []

    geo_noms   = await get_geo_noms(rows, db)
    pole_ids   = {r["pole_id"] for r in rows if r.get("pole_id")}
    pole_noms  = await get_pole_noms(pole_ids, db)
    naema_noms = await get_naema_noms(rows, db)

    # Charger les entreprises via zone_entreprises (avec statut)
    all_zone_ids = [r["id"] for r in rows]
    ze_res = await db.execute(text("""
        SELECT ze.zone_id, ze.entreprise_id, ze.statut,
               e.nom, e.forme_juridique, e.adresse, e.telephone, e.mail, e.siteweb,
               r.nom as region_nom
        FROM zone_entreprises ze
        JOIN entreprises_installees e ON e.id = ze.entreprise_id
        LEFT JOIN ref_regions r ON r.id = e.region_id
        WHERE ze.zone_id = ANY(:ids)
        ORDER BY ze.created_at, ze.id
    """), {"ids": all_zone_ids})
    # L'identifiant départage les entreprises ajoutées au même instant (un
    # import) : sans lui, leur ordre dépendait de la lecture de la table, et
    # la fiche d'une zone pouvait les lister autrement que la liste complète
    ze_map: dict = {}
    for ze in ze_res.fetchall():
        zd = dict(ze._mapping)
        ze_map.setdefault(zd["zone_id"], []).append({
            "id":           str(zd["entreprise_id"]),
            "entreprise_id":str(zd["entreprise_id"]),
            "statut":       zd["statut"],
            "entreprise": {
                "id":              zd["entreprise_id"],
                "nom":             zd["nom"],
                "forme_juridique": zd["forme_juridique"],
                "adresse":         zd["adresse"],
                "telephone":       zd["telephone"],
                "mail":            zd["mail"],
                "siteweb":         zd["siteweb"],
                "region_nom":      zd["region_nom"],
            }
        })

    result = []
    for r in rows:
        sec_ids = r.get("secteur_ids") or []
        bra_ids = r.get("branche_ids") or []
        act_ids = r.get("activite_ids") or []
        parts   = []
        for sid in sec_ids:
            nom = naema_noms.get(f"s_{sid}")
            if nom: parts.append(f"sec:{nom}")
        for bid in bra_ids:
            nom = naema_noms.get(f"b_{bid}")
            if nom: parts.append(f"bra:{nom}")
        for aid in act_ids:
            nom = naema_noms.get(f"a_{aid}")
            if nom: parts.append(f"act:{nom}")

        result.append({
            "id":                r["id"],
            "nom_zone":          r["nom_zone"],
            "type_zone":         r["type_zone"],
            "pole_id":           r["pole_id"],
            "pole_nom":          pole_noms.get(r["pole_id"]) if r.get("pole_id") else None,
            "description":       r["description"],
            "date_creation":     r["date_creation"].isoformat() if r.get("date_creation") else None,
            "decret_creation":   r["decret_creation"],
            "superficie":        float(r["superficie"]) if r.get("superficie") else None,
            "region_id":         r["region_id"],
            "departement_id":    r["departement_id"],
            "arrondissement_id": r["arrondissement_id"],
            "secteur_ids":       sec_ids,
            "branche_ids":       bra_ids,
            "activite_ids":      act_ids,
            "thematiques":       ", ".join(parts) if parts else None,
            "region_nom":        geo_noms.get(f"r_{r['region_id']}"),
            "departement_nom":   geo_noms.get(f"d_{r['departement_id']}"),
            "arrondissement_nom":geo_noms.get(f"a_{r['arrondissement_id']}"),
            "entreprises":       ze_map.get(r["id"], []),
            "fichiers":          r.get("fichiers", []),
        })
    return result


# ══════════════════════════════════════════════════════════════════════════════
# PÔLES
# ══════════════════════════════════════════════════════════════════════════════

def pole_to_dict(p) -> dict:
    return {
        "id":              p.id,
        "pole_territoire": p.pole_territoire,
        "localisation":    p.localisation,
        "region_ids":      p.region_ids or [],
        "description":     p.description,
    }


@router.get("/poles")
@en_cache("referentiels")
async def liste_poles(db: AsyncSession = Depends(get_db)):
    from app.models.zone_types import PoleTerritoire
    res = await db.execute(select(PoleTerritoire).order_by(PoleTerritoire.id))
    rows = [pole_to_dict(p) for p in res.scalars()]
    for r in rows:
        r["fichiers"] = []
    # Fichiers PDF attachés (chargés en une seule requête).
    # to_regclass évite un 500 si la migration 096 n'est pas encore appliquée.
    ids = [r["id"] for r in rows]
    has_table = (await db.execute(text("SELECT to_regclass('public.pole_fichiers')"))).scalar()
    if ids and has_table:
        fres = await db.execute(text(
            "SELECT id, pole_id, nom FROM pole_fichiers WHERE pole_id = ANY(:ids) ORDER BY created_at"
        ), {"ids": ids})
        fmap: dict = {}
        for f in fres.fetchall():
            fmap.setdefault(f._mapping["pole_id"], []).append({"id": f._mapping["id"], "titre": f._mapping["nom"]})
        for r in rows:
            r["fichiers"] = fmap.get(r["id"], [])
    return rows


@router.post("/poles", status_code=201)
async def creer_pole(payload: dict, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from app.models.zone_types import PoleTerritoire
    nom = payload.get("pole_territoire", "").strip()
    if not nom: raise HTTPException(422, "Le nom du pôle est obligatoire")
    region_ids = payload.get("region_ids", [])
    if region_ids:
        res = await db.execute(select(RefRegion).where(RefRegion.id.in_(region_ids)).order_by(RefRegion.nom))
        localisation = ", ".join(r.nom for r in res.scalars())
    else:
        localisation = None
    p = PoleTerritoire(
        pole_territoire=nom, region_ids=region_ids,
        localisation=localisation, description=payload.get("description") or None,
    )
    db.add(p); await db.flush(); await db.refresh(p)
    return pole_to_dict(p)


@router.patch("/poles/{pole_id}")
async def modifier_pole(pole_id: int, payload: dict, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from app.models.zone_types import PoleTerritoire
    res = await db.execute(select(PoleTerritoire).where(PoleTerritoire.id == pole_id))
    p = res.scalar_one_or_none()
    if not p: raise HTTPException(404, "Pôle introuvable")
    if payload.get("pole_territoire"):
        p.pole_territoire = payload["pole_territoire"]
    if "region_ids" in payload:
        region_ids = payload["region_ids"] or []
        p.region_ids = region_ids
        if region_ids:
            r = await db.execute(select(RefRegion).where(RefRegion.id.in_(region_ids)).order_by(RefRegion.nom))
            p.localisation = ", ".join(x.nom for x in r.scalars())
        else:
            p.localisation = None
    if "description" in payload:
        p.description = payload["description"] or None
    await db.flush(); await db.refresh(p)
    return pole_to_dict(p)


@router.delete("/poles/{pole_id}", status_code=204)
async def supprimer_pole(pole_id: int, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from app.models.zone_types import PoleTerritoire
    res = await db.execute(select(PoleTerritoire).where(PoleTerritoire.id == pole_id))
    p = res.scalar_one_or_none()
    if not p: raise HTTPException(404, "Pôle introuvable")
    # Fichiers physiques attachés au pôle
    fres = await db.execute(text("SELECT url FROM pole_fichiers WHERE pole_id = :id"), {"id": pole_id})
    for f in fres.fetchall():
        if f[0] and os.path.exists(f[0]):
            try: os.remove(f[0])
            except OSError: pass
    await db.delete(p); await db.flush()


# ── Fichiers PDF des pôles ─────────────────────────────────────────────────────

@router.post("/poles/{pole_id}/fichiers", status_code=201)
async def ajouter_fichier_pole(
    pole_id: int,
    titre:   str        = Form(""),
    fichier: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    contenu = await lire_pdf(fichier)
    unique_name = f"{uuid_lib.uuid4()}.pdf"
    dest = os.path.join(UPLOAD_DIR, unique_name)
    with open(dest, "wb") as f:
        f.write(contenu)
    res = await db.execute(text("""
        INSERT INTO pole_fichiers (pole_id, nom, url)
        VALUES (:pole_id, :nom, :url)
        RETURNING id
    """), {"pole_id": pole_id, "nom": titre or fichier.filename, "url": dest})
    fid = res.fetchone()[0]
    await db.flush()
    return {"id": fid, "titre": titre or fichier.filename}


@router.delete("/poles/{pole_id}/fichiers/{fichier_id}", status_code=204)
async def supprimer_fichier_pole(pole_id: int, fichier_id: int, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    res = await db.execute(text(
        "SELECT url FROM pole_fichiers WHERE id = :id AND pole_id = :pole_id"
    ), {"id": fichier_id, "pole_id": pole_id})
    f = res.fetchone()
    if not f: raise HTTPException(404, "Fichier introuvable")
    if f[0] and os.path.exists(f[0]):
        os.remove(f[0])
    await db.execute(text("DELETE FROM pole_fichiers WHERE id = :id"), {"id": fichier_id})
    await db.flush()


@router.get("/poles/{pole_id}/fichiers/{fichier_id}/download")
async def telecharger_fichier_pole(pole_id: int, fichier_id: int, db: AsyncSession = Depends(get_db)):
    res = await db.execute(text(
        "SELECT nom, url FROM pole_fichiers WHERE id = :id AND pole_id = :pole_id"
    ), {"id": fichier_id, "pole_id": pole_id})
    f = res.fetchone()
    if not f or not f[1]: raise HTTPException(404, "Fichier introuvable")
    # Fallback machine-indépendant si le chemin absolu enregistré n'existe plus
    path = f[1]
    if not os.path.exists(path):
        path = os.path.join(UPLOAD_DIR, os.path.basename(f[1]))
    if not os.path.exists(path):
        raise HTTPException(404, "Fichier introuvable sur le serveur")
    return FichierPartiel(path, filename=f"{f[0]}.pdf" if not f[0].lower().endswith(".pdf") else f[0], media_type="application/pdf")


# ══════════════════════════════════════════════════════════════════════════════
# ZONES
# ══════════════════════════════════════════════════════════════════════════════

@router.get("/entreprises-assignees")
async def entreprises_assignees(db: AsyncSession = Depends(get_db)):
    """IDs d'entreprises installées dans une zone. La liste vient du
    rattachement (zone_entreprises) : la copie que chaque zone en tenait
    (zones.entreprise_ids) gardait une entreprise repassée d'« installée » à
    « éligible »."""
    res = await db.execute(text("""
        SELECT DISTINCT ze.entreprise_id
          FROM zone_entreprises ze JOIN zones z ON z.id = ze.zone_id
         WHERE z.is_deleted = FALSE AND ze.statut = 'installee'
    """))
    return [r[0] for r in res.fetchall()]


async def _zones_avec_fichiers(db: AsyncSession, condition: str = "", params: Optional[dict] = None) -> list:
    """Les zones (lignes brutes), dans l'ordre de la liste, et leurs fichiers."""
    res = await db.execute(text(f"SELECT {COLONNES_ZONE} FROM zones WHERE is_deleted = FALSE{condition} ORDER BY nom_zone"),
                           params or {})
    rows = [dict(r._mapping) for r in res.fetchall()]
    if rows:
        zone_ids = [r["id"] for r in rows]
        fres = await db.execute(text(
            f"SELECT {COLONNES_FICHIER} FROM zone_fichiers WHERE zone_id = ANY(:ids) ORDER BY created_at"
        ), {"ids": zone_ids})
        fmap: dict = {}
        for f in fres.fetchall():
            fd = dict(f._mapping)
            fmap.setdefault(fd["zone_id"], []).append({
                "id": fd["id"], "titre": fd["nom"], "fichier_nom": fd["nom"], "url": fd["url"]
            })
        for r in rows:
            r["fichiers"] = fmap.get(r["id"], [])
    return rows


@router.get("")
@en_cache("zones")
async def liste_zones(type_zone: Optional[str] = Query(None), db: AsyncSession = Depends(get_db)):
    """Toutes les zones, chacune avec ses entreprises et ses fichiers : pour
    l'administration et l'application mobile. La page Zones lit les cartes
    (ci-dessous), puis la fiche de la zone qu'on ouvre."""
    condition, params = "", {}
    if type_zone:
        if type_zone not in TYPES_VALIDES:
            raise HTTPException(400, f"Type inconnu: {type_zone}")
        condition, params = " AND type_zone = :t", {"t": type_zone}
    return await enrichir_zones(await _zones_avec_fichiers(db, condition, params), db)


# ── GET /zones-types/cartes — la page Zones, sans la liste des entreprises ────
# La page recevait toutes les zones avec toutes leurs entreprises (4,7 Mo pour
# les 300 zones et 15 000 entreprises du banc, perf/RESULTATS-2026-11-08-accords.md)
# et n'en montrait que des compteurs : la liste des entreprises d'une zone ne
# sert qu'à sa fiche, demandée à l'ouverture (GET /zones-types/{id}). Arrivent
# ici les champs des cartes, les entreprises installées et éligibles de chaque
# zone, comptées, et les entreprises installées de chaque pôle (vue
# territoriale), comptées une fois chacune.
@router.get("/cartes")
@en_cache("zones")
async def cartes_zones(db: AsyncSession = Depends(get_db)):
    rows = [dict(r._mapping) for r in (await db.execute(text("""
        SELECT id, nom_zone, type_zone, pole_id, region_id, departement_id, arrondissement_id,
               date_creation, decret_creation, superficie
          FROM zones WHERE is_deleted = FALSE ORDER BY nom_zone"""))).fetchall()]
    if not rows:
        return {"zones": [], "installees_par_pole": {}}
    geo_noms = await get_geo_noms(rows, db)
    pole_noms = await get_pole_noms({r["pole_id"] for r in rows if r.get("pole_id")}, db)
    # Les entreprises de chaque zone, leur statut seul ; comme la liste
    # complète, la jointure écarte celles qui n'existent plus
    par_zone: dict = {}
    for zone_id, eid, statut in (await db.execute(text("""
        SELECT ze.zone_id, ze.entreprise_id, ze.statut
          FROM zone_entreprises ze JOIN entreprises_installees e ON e.id = ze.entreprise_id
         WHERE ze.zone_id = ANY(:ids)"""), {"ids": [r["id"] for r in rows]})).all():
        par_zone.setdefault(zone_id, []).append((eid, statut))

    # La règle de la vue territoriale (VueTerritorialeSenegal) : une entreprise
    # présente dans plusieurs zones d'un pôle y compte une fois, avec son statut
    # dans la première de ces zones, dans l'ordre de la liste
    vues: dict = {}
    installees_par_pole: dict = {}
    zones = []
    for r in rows:
        entreprises = par_zone.get(r["id"], [])
        if r.get("pole_id"):
            deja = vues.setdefault(r["pole_id"], set())
            for eid, statut in entreprises:
                if eid not in deja:
                    deja.add(eid)
                    if statut == "installee":
                        installees_par_pole[r["pole_id"]] = installees_par_pole.get(r["pole_id"], 0) + 1
        zones.append({
            "id":                 r["id"],
            "nom_zone":           r["nom_zone"],
            "type_zone":          r["type_zone"],
            "pole_id":            r["pole_id"],
            "pole_nom":           pole_noms.get(r["pole_id"]) if r.get("pole_id") else None,
            "date_creation":      r["date_creation"].isoformat() if r.get("date_creation") else None,
            "decret_creation":    r["decret_creation"],
            "superficie":         float(r["superficie"]) if r.get("superficie") else None,
            "region_id":          r["region_id"],
            "departement_id":     r["departement_id"],
            "arrondissement_id":  r["arrondissement_id"],
            "region_nom":         geo_noms.get(f"r_{r['region_id']}"),
            "departement_nom":    geo_noms.get(f"d_{r['departement_id']}"),
            "arrondissement_nom": geo_noms.get(f"a_{r['arrondissement_id']}"),
            "nb_installees":      sum(1 for _, s in entreprises if s == "installee"),
            "nb_eligibles":       sum(1 for _, s in entreprises if s == "eligible"),
        })
    return {"zones": zones, "installees_par_pole": installees_par_pole}


# ── GET /zones-types/{id} — la fiche d'une zone ───────────────────────────────
# Telle qu'elle figure dans la liste complète : entreprises, fichiers,
# thématiques. La page Zones la demande à l'ouverture de la fiche, et dès le
# survol de la carte.
@router.get("/{zone_id}")
@en_cache("zones")
async def fiche_zone(zone_id: str, db: AsyncSession = Depends(get_db)):
    rows = await _zones_avec_fichiers(db, " AND id = :id", {"id": zone_id})
    if not rows:
        raise HTTPException(404, "Zone introuvable")
    return (await enrichir_zones(rows, db))[0]


@router.post("", status_code=201)
async def creer_zone(
    type_zone:         str           = Form(...),
    nom_zone:          str           = Form(...),
    pole_id:           Optional[str] = Form(None),
    description:       Optional[str] = Form(None),
    date_creation:     Optional[str] = Form(None),
    decret_creation:   Optional[str] = Form(None),
    superficie:        Optional[str] = Form(None),
    region_id:         Optional[int] = Form(None),
    departement_id:    Optional[int] = Form(None),
    arrondissement_id: Optional[int] = Form(None),
    secteur_ids:       Optional[str] = Form(None),
    branche_ids:       Optional[str] = Form(None),
    activite_ids:      Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    if type_zone not in TYPES_VALIDES:
        raise HTTPException(400, f"Type inconnu: {type_zone}")

    zone_id = await next_zone_id(type_zone, db)

    await db.execute(text("""
        INSERT INTO zones
            (id, type_zone, nom_zone, pole_id, description, date_creation, decret_creation,
             superficie, region_id, departement_id, arrondissement_id,
             secteur_ids, branche_ids, activite_ids, is_deleted)
        VALUES
            (:id, :type_zone, :nom_zone, :pole_id, :description, :date_creation, :decret_creation,
             :superficie, :region_id, :departement_id, :arrondissement_id,
             :secteur_ids, :branche_ids, :activite_ids, FALSE)
    """), {
        "id": zone_id, "type_zone": type_zone, "nom_zone": nom_zone,
        "pole_id": to_int_or_none(pole_id),
        "description": description or None,
        "date_creation": parse_date(date_creation),
        "decret_creation": decret_creation or None,
        "superficie": float(superficie) if superficie else None,
        "region_id": region_id, "departement_id": departement_id,
        "arrondissement_id": arrondissement_id,
        "secteur_ids": parse_ids(secteur_ids),
        "branche_ids": parse_ids(branche_ids),
        "activite_ids": parse_ids(activite_ids),
    })
    await db.flush()

    res = await db.execute(text(f"SELECT {COLONNES_ZONE} FROM zones WHERE id = :id"), {"id": zone_id})
    row = dict(res.fetchone()._mapping)
    row["fichiers"] = []
    zones = await enrichir_zones([row], db)
    return zones[0]


class ZonePatchPayload(PydanticBaseModel):
    nom_zone:          Optional[str] = None
    pole_id:           Optional[str] = None
    description:       Optional[str] = "__UNSET__"
    date_creation:     Optional[str] = "__UNSET__"
    decret_creation:   Optional[str] = "__UNSET__"
    superficie:        Optional[str] = "__UNSET__"
    region_id:         Optional[str] = None
    departement_id:    Optional[str] = None
    arrondissement_id: Optional[str] = None
    secteur_ids:       Optional[str] = None
    branche_ids:       Optional[str] = None
    activite_ids:      Optional[str] = None


@router.patch("/{zone_id}")
async def modifier_zone(zone_id: str, payload: ZonePatchPayload, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    res = await db.execute(text("SELECT id FROM zones WHERE id = :id AND is_deleted = FALSE"), {"id": zone_id})
    row = res.fetchone()
    if not row: raise HTTPException(404, "Zone introuvable")

    updates = []
    params: dict = {"id": zone_id}

    if payload.nom_zone:
        updates.append("nom_zone = :nom_zone"); params["nom_zone"] = payload.nom_zone
    if payload.pole_id is not None:
        updates.append("pole_id = :pole_id"); params["pole_id"] = to_int_or_none(payload.pole_id)
    if payload.description != "__UNSET__":
        updates.append("description = :description"); params["description"] = payload.description or None
    if payload.decret_creation != "__UNSET__":
        updates.append("decret_creation = :decret_creation"); params["decret_creation"] = payload.decret_creation or None
    if payload.superficie != "__UNSET__":
        updates.append("superficie = :superficie")
        params["superficie"] = float(payload.superficie) if payload.superficie else None
    if payload.date_creation != "__UNSET__":
        updates.append("date_creation = :date_creation")
        params["date_creation"] = parse_date(payload.date_creation) if payload.date_creation else None
    if payload.region_id is not None:
        updates.append("region_id = :region_id"); params["region_id"] = to_int_or_none(payload.region_id)
    if payload.departement_id is not None:
        updates.append("departement_id = :departement_id"); params["departement_id"] = to_int_or_none(payload.departement_id)
    if payload.arrondissement_id is not None:
        updates.append("arrondissement_id = :arrondissement_id"); params["arrondissement_id"] = to_int_or_none(payload.arrondissement_id)
    if payload.secteur_ids is not None:
        updates.append("secteur_ids = :secteur_ids"); params["secteur_ids"] = parse_ids(payload.secteur_ids)
    if payload.branche_ids is not None:
        updates.append("branche_ids = :branche_ids"); params["branche_ids"] = parse_ids(payload.branche_ids)
    if payload.activite_ids is not None:
        updates.append("activite_ids = :activite_ids"); params["activite_ids"] = parse_ids(payload.activite_ids)

    if updates:
        updates.append("updated_at = NOW()")
        await db.execute(text(f"UPDATE zones SET {', '.join(updates)} WHERE id = :id"), params)
        await db.flush()

    res2 = await db.execute(text(f"SELECT {COLONNES_ZONE} FROM zones WHERE id = :id"), {"id": zone_id})
    row2 = dict(res2.fetchone()._mapping)
    fres = await db.execute(text(f"SELECT {COLONNES_FICHIER} FROM zone_fichiers WHERE zone_id = :id ORDER BY created_at"), {"id": zone_id})
    row2["fichiers"] = [{"id": f._mapping["id"], "titre": f._mapping["nom"], "url": f._mapping["url"]} for f in fres.fetchall()]
    zones = await enrichir_zones([row2], db)
    return zones[0]


@router.delete("/{zone_id}", status_code=204)
async def supprimer_zone(zone_id: str, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    # Supprimer les fichiers physiques
    fres = await db.execute(text("SELECT url FROM zone_fichiers WHERE zone_id = :id"), {"id": zone_id})
    for f in fres.fetchall():
        url = f._mapping["url"]
        if url and os.path.exists(url):
            os.remove(url)
    await db.execute(text("DELETE FROM zone_fichiers WHERE zone_id = :id"), {"id": zone_id})
    await db.execute(text("DELETE FROM zones WHERE id = :id"), {"id": zone_id})
    await db.flush()


# ══════════════════════════════════════════════════════════════════════════════
# ENTREPRISES ↔ ZONES  (table zone_entreprises avec statut)
# ══════════════════════════════════════════════════════════════════════════════

@router.get("/{zone_id}/entreprises-eligibles")
async def entreprises_eligibles(zone_id: str, db: AsyncSession = Depends(get_db)):
    """
    Retourne toutes les entreprises publiées avec leur statut vis-à-vis de la zone :
    - installee   : dans zone_entreprises avec statut='installee'
    - eligible_declaree : dans zone_entreprises avec statut='eligible'
    - eligible    : activité commune avec la zone, pas encore dans zone_entreprises
    - non_eligible: aucune activité commune
    """
    z = await db.execute(text(
        "SELECT activite_ids, region_id FROM zones WHERE id = :id"
    ), {"id": zone_id})
    zone_row = z.fetchone()
    if not zone_row:
        raise HTTPException(404, "Zone introuvable")
    zone_act_ids = set(zone_row[0] or [])
    zone_region = zone_row[1]

    # Entreprises déjà dans la table avec leur statut
    ze_res = await db.execute(text(
        "SELECT entreprise_id, statut FROM zone_entreprises WHERE zone_id = :zid"
    ), {"zid": zone_id})
    ze_map = {row[0]: row[1] for row in ze_res.fetchall()}

    # Toutes les entreprises publiées
    res = await db.execute(text("""
        SELECT e.id, e.nom, e.forme_juridique, e.activite_ids, r.nom as region_nom, e.region_id
        FROM entreprises_installees e
        LEFT JOIN ref_regions r ON r.id = e.region_id
        WHERE e.is_deleted = FALSE AND e.est_publie = TRUE
        ORDER BY e.nom
    """))

    result = []
    for row in res.fetchall():
        eid         = row[0]
        ent_act_ids = set(row[3] or [])
        commun      = zone_act_ids & ent_act_ids

        if eid in ze_map:
            statut = ze_map[eid]  # 'installee' ou 'eligible'
        elif commun:
            statut = "eligible"
        else:
            statut = "non_eligible"

        result.append({
            "id":               eid,
            "nom":              row[1],
            "forme_juridique":  row[2],
            "region_nom":       row[4],
            "activite_ids":     list(ent_act_ids),
            "activites_communes": list(commun),
            "statut":           statut,
            "en_base":          eid in ze_map,
            # Sa fiche porte une autre région que la zone : la déclarer
            # « installée » la laisserait comptée ailleurs (voir la garde).
            "hors_region":      zone_region is not None and row[5] is not None and row[5] != zone_region,
        })

    return result


async def _accorder_a_la_zone(db: AsyncSession, zone_id: str, entreprise_id: int) -> dict:
    """LA GARDE DU RATTACHEMENT « INSTALLÉE » (app/services/coherence_entreprises).
    Une entreprise installée dans une zone est dans la région de la zone : sa
    fiche en reprend ce qui lui manque – région, département, arrondissement,
    pôle –, et ce qui contredit la zone est signalé, pas écrasé. Les messages
    reviennent à l'écran de rattachement."""
    from app.services.coherence_entreprises import accorder_a_la_zone
    zone = (await db.execute(text("""
        SELECT z.nom_zone AS nom, z.region_id, r.nom AS region_nom, z.departement_id,
               z.arrondissement_id, z.pole_id, p.pole_territoire AS pole_nom
          FROM zones z
          LEFT JOIN ref_regions r ON r.id = z.region_id
          LEFT JOIN poles_territoires p ON p.id = z.pole_id
         WHERE z.id = :id"""), {"id": zone_id})).first()
    fiche = (await db.execute(text("""
        SELECT e.nom, e.region_id, r.nom AS region_nom, e.departement_id,
               e.arrondissement_id, e.pole_id, p.pole_territoire AS pole_nom
          FROM entreprises_installees e
          LEFT JOIN ref_regions r ON r.id = e.region_id
          LEFT JOIN poles_territoires p ON p.id = e.pole_id
         WHERE e.id = :id"""), {"id": entreprise_id})).first()
    if not zone or not fiche:
        return {}
    maj, messages = accorder_a_la_zone(dict(fiche._mapping), dict(zone._mapping))
    if maj:
        # Les colonnes viennent de la règle, jamais d'une saisie.
        assert set(maj) <= {"region_id", "departement_id", "arrondissement_id", "pole_id"}
        affectations = ", ".join(f"{c} = :{c}" for c in maj)
        await db.execute(text(f"UPDATE entreprises_installees SET {affectations}, updated_at = NOW() "
                              "WHERE id = :id"), {**maj, "id": entreprise_id})
    return messages


@router.post("/{zone_id}/entreprises", status_code=201)
async def ajouter_entreprise(
    zone_id:      str,
    entreprise_id:int,
    statut:       str = "installee",
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    if statut not in ("eligible", "installee"):
        raise HTTPException(400, "Statut invalide")

    # Upsert — si déjà présente, mettre à jour le statut
    await db.execute(text("""
        INSERT INTO zone_entreprises (zone_id, entreprise_id, statut)
        VALUES (:zid, :eid, :statut)
        ON CONFLICT (zone_id, entreprise_id) DO UPDATE SET statut = :statut
    """), {"zid": zone_id, "eid": entreprise_id, "statut": statut})

    messages: dict = {}
    if statut == "installee":
        messages = await _accorder_a_la_zone(db, zone_id, entreprise_id)

    await db.flush()
    return {"ok": True, "statut": statut, **messages}


@router.patch("/{zone_id}/entreprises/{entreprise_id}", status_code=200)
async def modifier_statut_entreprise(
    zone_id:      str,
    entreprise_id:int,
    payload:      dict,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    statut = payload.get("statut")
    if statut not in ("eligible", "installee"):
        raise HTTPException(400, "Statut invalide")

    await db.execute(text("""
        UPDATE zone_entreprises SET statut = :statut
        WHERE zone_id = :zid AND entreprise_id = :eid
    """), {"statut": statut, "zid": zone_id, "eid": entreprise_id})

    messages: dict = {}
    if statut == "installee":
        messages = await _accorder_a_la_zone(db, zone_id, entreprise_id)

    await db.flush()
    return {"ok": True, **messages}


@router.delete("/{zone_id}/entreprises/{entreprise_id}", status_code=204)
async def retirer_entreprise(zone_id: str, entreprise_id: int, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    await db.execute(text("""
        DELETE FROM zone_entreprises WHERE zone_id = :zid AND entreprise_id = :eid
    """), {"zid": zone_id, "eid": entreprise_id})
    await db.flush()


# ══════════════════════════════════════════════════════════════════════════════
# FICHIERS
# ══════════════════════════════════════════════════════════════════════════════

@router.post("/{zone_id}/fichiers", status_code=201)
async def ajouter_fichier(
    zone_id: str,
    titre:   str        = Form(""),
    fichier: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    contenu = await lire_pdf(fichier)
    unique_name = f"{uuid_lib.uuid4()}.pdf"
    dest = os.path.join(UPLOAD_DIR, unique_name)
    with open(dest, "wb") as f:
        f.write(contenu)
    res = await db.execute(text("""
        INSERT INTO zone_fichiers (zone_id, nom, url)
        VALUES (:zone_id, :nom, :url)
        RETURNING id
    """), {"zone_id": zone_id, "nom": titre or fichier.filename, "url": dest})
    fid = res.fetchone()[0]
    await db.flush()
    return {"id": fid, "titre": titre or fichier.filename, "fichier_nom": fichier.filename}


@router.delete("/{zone_id}/fichiers/{fichier_id}", status_code=204)
async def supprimer_fichier(zone_id: str, fichier_id: int, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    res = await db.execute(text(
        "SELECT url FROM zone_fichiers WHERE id = :id AND zone_id = :zone_id"
    ), {"id": fichier_id, "zone_id": zone_id})
    f = res.fetchone()
    if not f: raise HTTPException(404, "Fichier introuvable")
    if f[0] and os.path.exists(f[0]):
        os.remove(f[0])
    await db.execute(text("DELETE FROM zone_fichiers WHERE id = :id"), {"id": fichier_id})
    await db.flush()


@router.get("/{zone_id}/fichiers/{fichier_id}/download")
async def telecharger_fichier(zone_id: str, fichier_id: int, db: AsyncSession = Depends(get_db)):
    res = await db.execute(text(
        "SELECT nom, url FROM zone_fichiers WHERE id = :id AND zone_id = :zone_id"
    ), {"id": fichier_id, "zone_id": zone_id})
    f = res.fetchone()
    if not f or not f[1]: raise HTTPException(404, "Fichier introuvable")
    # Comme pour les pôles : le chemin enregistré, ou le même nom dans le
    # dossier des fichiers ; absent, une 404 et non plus une erreur 500
    path = f[1]
    if not os.path.exists(path):
        path = os.path.join(UPLOAD_DIR, os.path.basename(f[1]))
    if not os.path.exists(path):
        raise HTTPException(404, "Fichier introuvable sur le serveur")
    return FichierPartiel(path, filename=f[0], media_type="application/pdf")
