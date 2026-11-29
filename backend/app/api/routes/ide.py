from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, distinct

from app.core.database import get_db
from app.core.cache import en_cache
from app.core.auth import require_admin
from app.models.ide import IdeCnuced, IdeAnalyse, IdeKpiConfig
from app.models.shared import IdeCnucedMonde, RefGroupement, RefPays
from app.core.uploads import lire_import

router = APIRouter(prefix="/ide", tags=["IDE"])


# ── Calcul de tous les KPIs ───────────────────────────────────────────────────
def calc_kpis(rows: list) -> dict:
    def serie(direction, indicateur):
        return sorted([r for r in rows if r.direction==direction and r.indicateur==indicateur], key=lambda r: r.annee)
    def val(r): return float(r.valeur) if r.valeur is not None else None
    def last_valid(s): return next((r for r in reversed(s) if r.valeur is not None), None)
    def variation(v1, v2): return round((v1-v2)/abs(v2)*100,1) if v2 and v2!=0 else None

    fe = serie("entrant","flux"); fs = serie("sortant","flux")
    se = serie("entrant","stock"); ss = serie("sortant","stock")

    lfe = last_valid(fe); lfs = last_valid(fs)
    lse = last_valid(se); lss = last_valid(ss)

    pfe = next((r for r in reversed(fe) if r.annee < lfe.annee and r.valeur is not None), None) if lfe else None
    pfs = next((r for r in reversed(fs) if r.annee < lfs.annee and r.valeur is not None), None) if lfs else None
    pse = next((r for r in reversed(se) if r.annee < lse.annee and r.valeur is not None), None) if lse else None
    pss = next((r for r in reversed(ss) if r.annee < lss.annee and r.valeur is not None), None) if lss else None

    rec_fe = max((r for r in fe if r.valeur is not None), key=lambda r: r.valeur, default=None)
    rec_fs = max((r for r in fs if r.valeur is not None), key=lambda r: r.valeur, default=None)

    fe5   = [val(r) for r in fe[-5:] if r.valeur is not None]
    moy5  = round(sum(fe5)/len(fe5),1) if fe5 else None

    fe_now = val(lfe) if lfe else None
    fe_10  = next((val(r) for r in reversed(fe) if lfe and r.annee==lfe.annee-10 and r.valeur is not None), None)
    var10  = variation(fe_now, fe_10) if fe_now and fe_10 else None

    se_first = next((r for r in se if r.valeur is not None), None)
    tcam = None
    if se_first and lse and lse.annee > se_first.annee and se_first.valeur and lse.valeur:
        n = lse.annee - se_first.annee
        tcam = round(((float(lse.valeur)/float(se_first.valeur))**(1/n)-1)*100,1)

    se_1990 = next((val(r) for r in se if r.annee==1990 and r.valeur is not None), None)
    mult = round(val(lse)/se_1990,1) if lse and se_1990 and se_1990>0 else None

    bal  = round(val(lfe)-val(lfs),1) if lfe and lfs and lfe.annee==lfs.annee else None
    pbal_fe = next((r for r in reversed(fe) if lfe and r.annee==lfe.annee-1 and r.valeur is not None), None)
    pbal_fs = next((r for r in reversed(fs) if lfs and r.annee==lfs.annee-1 and r.valeur is not None), None)
    pbal = round(val(pbal_fe)-val(pbal_fs),1) if pbal_fe and pbal_fs else None

    ratio = round(val(lse)/val(lss),1) if lse and lss and val(lss) and val(lss)>0 else None

    consec = 0
    for i in range(len(fe)-1, 0, -1):
        if fe[i].valeur is not None and fe[i-1].valeur is not None and float(fe[i].valeur)>float(fe[i-1].valeur):
            consec += 1
        else:
            break

    total = round(sum(val(r) for r in fe if r.valeur is not None), 1)

    periode_rec  = [val(r) for r in fe if 2020<=r.annee<=2024 and r.valeur is not None]
    periode_prev = [val(r) for r in fe if 2015<=r.annee<=2019 and r.valeur is not None]
    moy_rec  = sum(periode_rec)/len(periode_rec)   if periode_rec  else None
    moy_prev = sum(periode_prev)/len(periode_prev) if periode_prev else None
    acceleration = variation(moy_rec, moy_prev) if moy_rec and moy_prev else None

    return {
        "flux_entrant_dernier":        {"valeur":val(lfe),"annee":lfe.annee if lfe else None,"variation":variation(val(lfe),val(pfe)),"unite":"M$","sens":"hausse_bien"},
        "flux_entrant_record":         {"valeur":val(rec_fe),"annee":rec_fe.annee if rec_fe else None,"variation":None,"unite":"M$","sens":"info"},
        "flux_entrant_moy5":           {"valeur":moy5,"annee":None,"variation":None,"unite":"M$","sens":"info"},
        "flux_entrant_var10":          {"valeur":var10,"annee":None,"variation":None,"unite":"%","sens":"hausse_bien"},
        "stock_entrant_dernier":       {"valeur":val(lse),"annee":lse.annee if lse else None,"variation":variation(val(lse),val(pse)),"unite":"M$","sens":"hausse_bien"},
        "stock_entrant_multiplication":{"valeur":mult,"annee":None,"variation":None,"unite":"×","sens":"info"},
        "stock_entrant_tcam":          {"valeur":tcam,"annee":None,"variation":None,"unite":"%","sens":"info"},
        "flux_sortant_dernier":        {"valeur":val(lfs),"annee":lfs.annee if lfs else None,"variation":variation(val(lfs),val(pfs)),"unite":"M$","sens":"baisse_bien"},
        "flux_sortant_record":         {"valeur":val(rec_fs),"annee":rec_fs.annee if rec_fs else None,"variation":None,"unite":"M$","sens":"info"},
        "stock_sortant_dernier":       {"valeur":val(lss),"annee":lss.annee if lss else None,"variation":variation(val(lss),val(pss)),"unite":"M$","sens":"baisse_bien"},
        "balance_derniere":            {"valeur":bal,"annee":lfe.annee if lfe else None,"variation":variation(bal,pbal) if bal and pbal else None,"unite":"M$","sens":"hausse_bien"},
        "ratio_stock":                 {"valeur":ratio,"annee":None,"variation":None,"unite":"×","sens":"info"},
        "annees_hausse_consecutive":   {"valeur":consec,"annee":None,"variation":None,"unite":"ans","sens":"info"},
        "flux_entrant_total_periode":  {"valeur":total,"annee":None,"variation":None,"unite":"M$","sens":"info"},
        "flux_entrant_acceleration":   {"valeur":acceleration,"annee":None,"variation":None,"unite":"%","sens":"hausse_bien"},
    }


# ── GET /ide/monde/groupements ────────────────────────────────────────────────
@router.get("/monde/groupements")
@en_cache("ide")
async def liste_monde_groupements(db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(IdeCnucedMonde.code, IdeCnucedMonde.nom_fr, IdeCnucedMonde.categorie)
        .distinct()
        .order_by(IdeCnucedMonde.categorie, IdeCnucedMonde.nom_fr)
    )
    return [{"code": code, "nom_fr": nom_fr, "categorie": categorie}
            for code, nom_fr, categorie in res.all()]


# ── GET /ide/monde/details ────────────────────────────────────────────────────
# Données individuelles par pays pour un groupement donné (heatmap, radar, etc.)
@router.get("/monde/details")
@en_cache("ide")
async def get_monde_details(
    code:       str            = Query(...),
    annee_min:  Optional[int]  = Query(None),
    annee_max:  Optional[int]  = Query(None),
    indicateur: Optional[str]  = Query(None),
    direction:  Optional[str]  = Query(None),
    db: AsyncSession = Depends(get_db),
):
    grp_res = await db.execute(select(RefGroupement).where(RefGroupement.code == code))
    grp = grp_res.scalar_one_or_none()
    if not grp or not grp.pays_ids:
        return []

    q = select(IdeCnuced).where(IdeCnuced.ref_pays_id.in_(grp.pays_ids))
    if annee_min:   q = q.where(IdeCnuced.annee >= annee_min)
    if annee_max:   q = q.where(IdeCnuced.annee <= annee_max)
    if indicateur:  q = q.where(IdeCnuced.indicateur == indicateur)
    if direction:   q = q.where(IdeCnuced.direction == direction)
    q = q.order_by(IdeCnuced.pays, IdeCnuced.annee)

    res = await db.execute(q)
    rows = res.scalars().all()

    # Enrichir avec code_iso3
    ref_ids = list({r.ref_pays_id for r in rows if r.ref_pays_id})
    pays_map: dict = {}
    if ref_ids:
        rp_res = await db.execute(select(RefPays).where(RefPays.id.in_(ref_ids)))
        pays_map = {p.id: p for p in rp_res.scalars().all()}

    def f(v): return float(v) if v is not None else None
    return [{"pays": r.pays, "ref_pays_id": r.ref_pays_id,
             "code_iso3": pays_map.get(r.ref_pays_id, None) and pays_map[r.ref_pays_id].code_iso3,
             "annee": r.annee, "indicateur": r.indicateur, "direction": r.direction, "valeur": f(r.valeur)}
            for r in rows]


# ── GET /ide/monde/global ─────────────────────────────────────────────────────
# Vue mondiale : somme de tous les pays par année (séries entrant/sortant) et
# top 10 des pays récepteurs / émetteurs sur la période (cumul), pour un
# indicateur donné (flux, greenfield_valeur, ma_valeur…).
@router.get("/monde/global")
@en_cache("ide")
async def get_monde_global(
    indicateur: str           = Query(default="flux"),
    code:       Optional[str] = Query(None),    # groupement : restreint à ses pays membres
    annee_min:  Optional[int] = Query(None),
    annee_max:  Optional[int] = Query(None),
    annees:     Optional[str] = Query(None),    # "2003,2008" — année(s) précises
    db: AsyncSession = Depends(get_db),
):
    from sqlalchemy import func as _f, or_

    conds = [IdeCnuced.indicateur == indicateur, IdeCnuced.valeur.is_not(None)]
    if code:
        grp_res = await db.execute(select(RefGroupement).where(RefGroupement.code == code))
        grp = grp_res.scalar_one_or_none()
        if not grp or not grp.pays_ids:
            return {"series": {"entrant": [], "sortant": []}, "tops": {"entrant": [], "sortant": []}}
        conds.append(IdeCnuced.ref_pays_id.in_(grp.pays_ids))
    if annees:
        liste = [int(a.strip()) for a in annees.split(",") if a.strip().isdigit()]
        if liste:
            conds.append(IdeCnuced.annee.in_(liste))
    else:
        if annee_min: conds.append(IdeCnuced.annee >= annee_min)
        if annee_max: conds.append(IdeCnuced.annee <= annee_max)

    # Séries mondiales : somme de tous les pays, par année et direction
    s_res = await db.execute(
        select(IdeCnuced.direction, IdeCnuced.annee, _f.sum(IdeCnuced.valeur))
        .where(*conds).group_by(IdeCnuced.direction, IdeCnuced.annee)
        .order_by(IdeCnuced.annee)
    )
    series: dict = {"entrant": [], "sortant": []}
    for direction, annee, somme in s_res.all():
        if direction in series:
            series[direction].append({"annee": annee, "valeur": float(somme or 0)})

    # Top 10 des pays par direction (cumul sur la période demandée)
    t_res = await db.execute(
        select(IdeCnuced.direction, IdeCnuced.pays, _f.sum(IdeCnuced.valeur).label("v"))
        .where(*conds).group_by(IdeCnuced.direction, IdeCnuced.pays)
    )
    tops: dict = {"entrant": [], "sortant": []}
    for direction, pays, somme in t_res.all():
        if direction in tops:
            tops[direction].append({"pays": pays, "valeur": float(somme or 0)})
    for direction in tops:
        classement = sorted(tops[direction], key=lambda x: x["valeur"], reverse=True)
        for i, t in enumerate(classement):
            t["rang"] = i + 1
        retenu = classement[:10]
        # Le Sénégal est toujours mis en avant : hors top 10, il est ajouté
        # à la suite avec son rang réel dans le classement
        sen = next((t for t in classement if t["pays"] in ("Sénégal", "Senegal")), None)
        if sen and sen["rang"] > 10:
            retenu = retenu + [sen]
        tops[direction] = retenu

    # Drapeaux : code ISO2 par nom (nom_fr ou nom_cnuced)
    noms = list({t["pays"] for d in tops.values() for t in d})
    iso2: dict = {}
    if noms:
        refs = (await db.execute(
            select(RefPays).where(or_(RefPays.nom_fr.in_(noms), RefPays.nom_cnuced.in_(noms)))
        )).scalars().all()
        for p in refs:
            if p.nom_fr: iso2.setdefault(p.nom_fr, p.code_iso2)
            if p.nom_cnuced: iso2.setdefault(p.nom_cnuced, p.code_iso2)
    for d in tops.values():
        for t in d:
            t["code_iso2"] = iso2.get(t["pays"])

    return {"series": series, "tops": tops}


# ── GET /ide/monde ─────────────────────────────────────────────────────────────
@router.get("/monde")
@en_cache("ide")
async def get_monde(
    codes_list: Optional[str] = Query(None),   # "CEDEAO,G7"
    annee_min:  Optional[int] = Query(None),
    annee_max:  Optional[int] = Query(None),
    annees:     Optional[str] = Query(None),    # "2003,2008,2020"
    db: AsyncSession = Depends(get_db),
):
    q = select(IdeCnucedMonde)
    if codes_list:
        codes = [c.strip() for c in codes_list.split(",") if c.strip()]
        q = q.where(IdeCnucedMonde.code.in_(codes))
    if annees:
        liste = [int(a.strip()) for a in annees.split(",") if a.strip().isdigit()]
        if liste: q = q.where(IdeCnucedMonde.annee.in_(liste))
    else:
        if annee_min: q = q.where(IdeCnucedMonde.annee >= annee_min)
        if annee_max: q = q.where(IdeCnucedMonde.annee <= annee_max)
    q = q.order_by(IdeCnucedMonde.code, IdeCnucedMonde.annee)
    res = await db.execute(q)
    def f(v): return float(v) if v is not None else None
    return [{"code":r.code,"nom_fr":r.nom_fr,"categorie":r.categorie,"annee":r.annee,
             "indicateur":r.indicateur,"direction":r.direction,"moyenne":f(r.moyenne),
             "somme":f(r.somme),"min":f(r.min),"max":f(r.max),
             "variance":f(r.variance),"ecart_type":f(r.ecart_type)}
            for r in res.scalars().all()]


# ── GET /ide/cnuced — données brutes ──────────────────────────────────────────
@router.get("/cnuced")
@en_cache("ide")
async def get_cnuced(
    direction:  Optional[str] = Query(None),
    indicateur: Optional[str] = Query(None),
    pays:       Optional[str] = Query(None),       # un seul pays
    pays_list:  Optional[str] = Query(None),       # plusieurs pays séparés par virgule
    annee_min:  Optional[int] = Query(None),
    annee_max:  Optional[int] = Query(None),
    annees:     Optional[str] = Query(None),       # années spécifiques : "2003,2008,2020"
    db: AsyncSession = Depends(get_db),
):
    from sqlalchemy import and_, or_
    q = select(IdeCnuced)

    # Filtre pays : liste ou pays unique
    if pays_list:
        noms = [p.strip() for p in pays_list.split(",") if p.strip()]
        q = q.where(IdeCnuced.pays.in_(noms))
    elif pays:
        q = q.where(IdeCnuced.pays == pays)
    else:
        q = q.where(IdeCnuced.pays == "Sénégal")

    if direction:  q = q.where(IdeCnuced.direction  == direction)
    if indicateur: q = q.where(IdeCnuced.indicateur == indicateur)

    # Filtre années : spécifiques ou plage
    if annees:
        liste_annees = [int(a.strip()) for a in annees.split(",") if a.strip().isdigit()]
        if liste_annees: q = q.where(IdeCnuced.annee.in_(liste_annees))
    else:
        if annee_min: q = q.where(IdeCnuced.annee >= annee_min)
        if annee_max: q = q.where(IdeCnuced.annee <= annee_max)

    q = q.order_by(IdeCnuced.pays, IdeCnuced.annee)
    res = await db.execute(q)
    return [{"annee":r.annee, "valeur":float(r.valeur) if r.valeur is not None else None,
             "direction":r.direction, "indicateur":r.indicateur, "pays":r.pays}
            for r in res.scalars().all()]


# ── GET /ide/cnuced/pays-disponibles ─────────────────────────────────────────
@router.get("/cnuced/pays-disponibles")
@en_cache("ide")
async def get_pays_disponibles(db: AsyncSession = Depends(get_db)):
    """Retourne les pays qui ont des données IDE, avec leur code ISO"""
    from sqlalchemy import distinct
    from app.models.shared import RefPays
    from sqlalchemy import or_
    res = await db.execute(select(distinct(IdeCnuced.pays)).order_by(IdeCnuced.pays))
    noms = [r[0] for r in res.fetchall()]
    # Enrichir avec ref_pays en une seule requête (indexé par nom_fr et nom_cnuced)
    refs = (await db.execute(
        select(RefPays).where(or_(RefPays.nom_fr.in_(noms), RefPays.nom_cnuced.in_(noms)))
    )).scalars().all() if noms else []
    par_nom: dict = {}
    for p in refs:
        if p.nom_fr:
            par_nom.setdefault(p.nom_fr, p)
        if p.nom_cnuced:
            par_nom.setdefault(p.nom_cnuced, p)
    result = []
    for nom in noms:
        pays_obj = par_nom.get(nom)
        result.append({
            "nom": nom,
            "code_iso2":   pays_obj.code_iso2   if pays_obj else None,
            "code_iso3":   pays_obj.code_iso3   if pays_obj else None,
            "continent":   pays_obj.continent   if pays_obj else None,
            "region_geo":  pays_obj.region_geo  if pays_obj else None,
        })
    return result


# ── GET /ide/secteurs ─────────────────────────────────────────────────────────
# Référentiel des secteurs / branches CNUCED, hiérarchisé (FR pour l'affichage).
@router.get("/secteurs")
@en_cache("ide")
async def get_secteurs(db: AsyncSession = Depends(get_db)):
    from app.models.ide import IdeSecteur
    rows = (await db.execute(select(IdeSecteur).order_by(IdeSecteur.parent_id.nullsfirst(), IdeSecteur.ordre))).scalars().all()
    secteurs = [
        {"id": r.id, "nom_en": r.nom_en, "nom_fr": r.nom_fr, "branches": []}
        for r in rows if r.parent_id is None
    ]
    par_id = {sec["id"]: sec for sec in secteurs}
    for r in rows:
        if r.parent_id is not None and r.parent_id in par_id:
            par_id[r.parent_id]["branches"].append({"id": r.id, "nom_en": r.nom_en, "nom_fr": r.nom_fr})
    return secteurs


# ── GET /ide/cnuced/annees ────────────────────────────────────────────────────
# Bornes d'années réellement disponibles, globales et par catégorie de données
# (fluxstock / greenfield / fusion) : la page publique aligne ses sliders et
# pastilles dessus automatiquement à chaque nouvel import (ex. millésime 2026).
@router.get("/cnuced/annees")
@en_cache("ide")
async def get_cnuced_annees(db: AsyncSession = Depends(get_db)):
    from sqlalchemy import func
    rows = (await db.execute(
        select(IdeCnuced.indicateur, func.min(IdeCnuced.annee), func.max(IdeCnuced.annee))
        .where(IdeCnuced.valeur.isnot(None))
        .group_by(IdeCnuced.indicateur)
    )).all()

    def cat(ind: str) -> str:
        if ind.startswith("greenfield"): return "greenfield"
        if ind.startswith("ma_"): return "fusion"
        return "fluxstock"

    categories: dict[str, dict] = {}
    for ind, mn, mx in rows:
        c = cat(ind)
        cur = categories.get(c)
        categories[c] = {
            "annee_min": mn if cur is None else min(cur["annee_min"], mn),
            "annee_max": mx if cur is None else max(cur["annee_max"], mx),
        }

    gmin = min((c["annee_min"] for c in categories.values()), default=1990)
    gmax = max((c["annee_max"] for c in categories.values()), default=2024)
    return {"annee_min": gmin, "annee_max": gmax, "categories": categories}


# ── GET /ide/cnuced/kpis-calcules ─────────────────────────────────────────────
@router.get("/cnuced/kpis-calcules")
@en_cache("ide")
async def get_kpis_calcules(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(IdeCnuced).where(IdeCnuced.pays=="Sénégal").order_by(IdeCnuced.annee))
    return calc_kpis(list(res.scalars().all()))


# ── GET /ide/kpis-config ──────────────────────────────────────────────────────
@router.get("/kpis-config")
@en_cache("ide")
async def get_kpis_config(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(IdeKpiConfig).order_by(IdeKpiConfig.ordre))
    return [{"id":k.id,"code":k.code,"label":k.label,"description":k.description,"est_actif":k.est_actif,"ordre":k.ordre}
            for k in res.scalars().all()]


# ── GET /ide/kpis-config/actifs ───────────────────────────────────────────────
@router.get("/kpis-config/actifs")
@en_cache("ide")
async def get_kpis_actifs(db: AsyncSession = Depends(get_db)):
    res_conf = await db.execute(select(IdeKpiConfig).where(IdeKpiConfig.est_actif==True).order_by(IdeKpiConfig.ordre))
    configs  = res_conf.scalars().all()
    if not configs: return []
    if len(configs) > 4: configs = configs[:4]
    res_data = await db.execute(select(IdeCnuced).where(IdeCnuced.pays=="Sénégal").order_by(IdeCnuced.annee))
    kpis     = calc_kpis(list(res_data.scalars().all()))
    return [{"code":k.code,"label":k.label,"ordre":k.ordre,**kpis.get(k.code,{})} for k in configs]


# ── PATCH /ide/kpis-config/:id ────────────────────────────────────────────────
@router.patch("/kpis-config/{kpi_id}")
async def modifier_kpi_config(kpi_id: int, payload: dict, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from fastapi import HTTPException
    res = await db.execute(select(IdeKpiConfig).where(IdeKpiConfig.id==kpi_id))
    k   = res.scalar_one_or_none()
    if not k: raise HTTPException(404, "KPI introuvable")
    if "est_actif" in payload: k.est_actif = payload["est_actif"]
    if "ordre"     in payload: k.ordre     = int(payload["ordre"])
    await db.flush()
    return {"id":k.id,"code":k.code,"label":k.label,"est_actif":k.est_actif,"ordre":k.ordre}


# ── GET /ide/analyses ─────────────────────────────────────────────────────────
@router.get("/analyses")
@en_cache("ide")
async def liste_analyses(
    source: Optional[str]  = Query(None),
    publie: Optional[bool] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    q = select(IdeAnalyse)
    if source: q = q.where(IdeAnalyse.source == source)
    if publie is not None: q = q.where(IdeAnalyse.est_publie == publie)
    q = q.order_by(IdeAnalyse.ordre, IdeAnalyse.created_at.desc())
    res = await db.execute(q)
    return [analyse_to_dict(a) for a in res.scalars().all()]


def analyse_to_dict(a: IdeAnalyse) -> dict:
    return {"id":a.id,"source":a.source,"titre":a.titre,"commentaire":a.commentaire,
            "direction":a.direction,"indicateur":a.indicateur,"annee_debut":a.annee_debut,
            "annee_fin":a.annee_fin,"est_publie":a.est_publie,"ordre":a.ordre,
            "created_at":a.created_at.isoformat() if a.created_at else None}


# ── POST /ide/analyses ────────────────────────────────────────────────────────
@router.post("/analyses", status_code=201)
async def creer_analyse(payload: dict, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from fastapi import HTTPException
    if not payload.get("titre") or not payload.get("commentaire"):
        raise HTTPException(422, "Titre et commentaire obligatoires")
    a = IdeAnalyse(
        source      = payload.get("source","cnuced"),
        titre       = payload["titre"],
        commentaire = payload["commentaire"],
        direction   = payload.get("direction") or None,
        indicateur  = payload.get("indicateur") or None,
        annee_debut = int(payload["annee_debut"]) if payload.get("annee_debut") else None,
        annee_fin   = int(payload["annee_fin"])   if payload.get("annee_fin")   else None,
        ordre       = int(payload.get("ordre",0)),
    )
    db.add(a); await db.flush()
    return analyse_to_dict(a)


# ── PATCH /ide/analyses/:id ───────────────────────────────────────────────────
@router.patch("/analyses/{analyse_id}")
async def modifier_analyse(analyse_id: int, payload: dict, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from fastapi import HTTPException
    res = await db.execute(select(IdeAnalyse).where(IdeAnalyse.id==analyse_id))
    a   = res.scalar_one_or_none()
    if not a: raise HTTPException(404, "Analyse introuvable")
    for f in ["titre","commentaire","direction","indicateur","source"]:
        if f in payload: setattr(a, f, payload[f] or None)
    for f in ["annee_debut","annee_fin"]:
        if f in payload: setattr(a, f, int(payload[f]) if payload[f] else None)
    if "ordre"     in payload: a.ordre     = int(payload.get("ordre",0))
    if "est_publie" in payload: a.est_publie = payload["est_publie"]
    await db.flush()
    return analyse_to_dict(a)


# ── DELETE /ide/analyses/:id ──────────────────────────────────────────────────
@router.delete("/analyses/{analyse_id}", status_code=204)
async def supprimer_analyse(analyse_id: int, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from fastapi import HTTPException
    res = await db.execute(select(IdeAnalyse).where(IdeAnalyse.id==analyse_id))
    a   = res.scalar_one_or_none()
    if not a: raise HTTPException(404, "Analyse introuvable")
    await db.delete(a); await db.flush()


# ── GET /ide/pays-ref ─────────────────────────────────────────────────────────
@router.get("/pays-ref")
@en_cache("ide")
async def get_pays_ref(db: AsyncSession = Depends(get_db)):
    from app.models.shared import RefPays
    res = await db.execute(
        select(RefPays).where(RefPays.actif == True).order_by(RefPays.nom_fr)
    )
    return [
        {
            "id": p.id,
            "nom_fr": p.nom_fr,
            "nom_cnuced": p.nom_cnuced,
            "code_iso2": p.code_iso2,
            "continent": p.continent,
            "region_geo": p.region_geo,
            "niveau_revenu": p.niveau_revenu,
        }
        for p in res.scalars().all()
    ]


# ── Helpers import / parse ────────────────────────────────────────────────────
# Format CSV CNUCED : Economy_Label | Year | <serie>_Value  (1 ligne par année)

from fastapi import UploadFile, File, Form
from typing import List
import csv, io

# ── Helpers import / parse ────────────────────────────────────────────────────
# Format CSV CNUCED : Economy_Label | Year | <serie>_Value  (1 ligne par année)
# Supporte les fichiers mono-pays ET multi-pays dans le même fichier.

from fastapi import UploadFile, File, Form
from typing import List
import csv, io

def _parse_cnuced_file(contenu: bytes, nom_fichier: str) -> dict[str, list[tuple[int, float | None]]]:
    """Retourne {economy_label: [(annee, valeur), ...]} — supporte fichiers multi-pays."""
    ext = (nom_fichier or "").lower().rsplit(".", 1)[-1]

    if ext in ("xlsx", "xls"):
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(contenu), data_only=True)
        ws = wb.active
        data = list(ws.iter_rows(values_only=True))
    else:
        texte = contenu.decode("utf-8-sig", errors="replace")
        sep = "," if texte[:2048].count(",") >= texte[:2048].count(";") else ";"
        data = list(csv.reader(io.StringIO(texte), delimiter=sep))

    header_labels = {c.strip().lower() for c in (data[0] if data else []) if c}
    SKIP = {"economy_label", "economy", "économie", "pays"}

    result: dict[str, list[tuple[int, float | None]]] = {}
    for row in data[1:]:
        try:
            label = str(row[0]).strip() if row[0] else ""
            if not label or label.lower() in SKIP:
                continue
            annee = int(str(row[1]).strip())
            if not (1970 <= annee <= 2050):
                continue
            raw = str(row[2]).strip() if len(row) > 2 else ""
            valeur = None if raw in ("", "...", "\u2014", "\u2013", "-", "n.d.", "N/A") else float(
                raw.replace(",", ".").replace(" ", "").replace("\xa0", "")
            )
            result.setdefault(label, []).append((annee, valeur))
        except (ValueError, IndexError):
            continue
    return result


# ── Parseur « Annex tables » (World Investment Report UNCTAD) ────────────────
# Format large : lignes de titre, puis en-tête `Region/economy | 1990 | … | 2025`,
# une ligne par économie avec les années en colonnes (millions USD). Les lignes
# d'agrégats régionaux et les notes de bas de page sont ignorées.

_ANNEX_AGREGATS = {
    "world", "developed economies", "developing economies", "memorandum",
    "europe", "european union", "other europe", "other developed europe",
    "north america", "other developed economies",
    "africa", "north africa", "other africa", "central africa", "east africa",
    "southern africa", "west africa",
    "asia", "east and south-east asia", "east asia", "south-east asia",
    "south asia", "west asia", "central asia",
    "latin america and the caribbean", "south and central america",
    "south america", "central america", "caribbean", "oceania",
    "least developed countries (ldcs)", "landlocked countries (llcs)",
    "landlocked developing countries (lldcs)",
    "small island developing states (sids)",
}


def _parse_annex_file(contenu: bytes, nom_fichier: str) -> dict[str, list[tuple[int, float | None]]]:
    """Retourne {economy_label: [(annee, valeur), ...]} depuis une Annex table UNCTAD."""
    ext = (nom_fichier or "").lower().rsplit(".", 1)[-1]

    if ext in ("xlsx", "xls"):
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(contenu), data_only=True)
        ws = wb.active
        data = list(ws.iter_rows(values_only=True))
    else:
        texte = contenu.decode("utf-8-sig", errors="replace")
        sep = "," if texte[:2048].count(",") >= texte[:2048].count(";") else ";"
        data = list(csv.reader(io.StringIO(texte), delimiter=sep))

    def _annee(cell) -> int | None:
        try:
            a = int(str(cell).strip())
            return a if 1900 <= a <= 2100 else None
        except (ValueError, TypeError):
            return None

    # En-tête : première ligne (parmi les 10 premières) avec au moins 5 années
    annees_cols: dict[int, int] = {}
    debut = 0
    for i, row in enumerate(data[:10]):
        cols = {ci: a for ci, cell in enumerate(row[1:], start=1) if (a := _annee(cell)) is not None}
        if len(cols) >= 5:
            annees_cols, debut = cols, i + 1
            break
    if not annees_cols:
        raise ValueError("en-tête introuvable (ligne « Region/economy | 1990 | … » attendue)")

    def _valeur(cell) -> float | None:
        if cell is None:
            return None
        if isinstance(cell, (int, float)):
            return float(cell)
        raw = str(cell).strip()
        if raw in ("", "...", "..", "\u2014", "\u2013", "-", "n.d.", "N/A"):
            return None
        try:
            return float(raw.replace(",", ".").replace(" ", "").replace("\xa0", ""))
        except ValueError:
            return None

    result: dict[str, list[tuple[int, float | None]]] = {}
    for row in data[debut:]:
        label = str(row[0]).strip() if row and row[0] is not None else ""
        low = label.lower()
        if not label or low in _ANNEX_AGREGATS or low.startswith(("source:", "note:")):
            continue
        lignes = [(annee, _valeur(row[ci]) if ci < len(row) else None) for ci, annee in sorted(annees_cols.items(), key=lambda kv: kv[1])]
        if all(v is None for _, v in lignes):
            continue  # ligne vide / décorative
        result.setdefault(label, []).extend(lignes)
    return result


def _normalize_name(s: str) -> str:
    """Normalise un nom de pays : supprime accents, minuscules, apostrophes,
    et suffixes temporels UNCTAD comme ‘(...2011)’, ‘(..1991)’, ‘(...)’."""
    import unicodedata, re
    s = re.sub(r"\s*\(\.+\d*\)", "", s)   # "Ethiopie (...1991)" → "Ethiopie"
    s = s.replace("’", "’").replace("’", "’").replace("`", "’")
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return s.lower().strip()


async def _resolve_ref_pays(db, label: str, tous: list | None = None):
    """Résout un nom UNCTAD → RefPays. Essaie d'abord exact, puis normalisé
    (sans accents). `tous` : liste préchargée de RefPays pour éviter de
    recharger la table à chaque label non résolu pendant un import."""
    from app.models.shared import RefPays
    from sqlalchemy import or_

    # 1. Correspondance exacte
    res = await db.execute(
        select(RefPays).where(or_(RefPays.nom_cnuced == label, RefPays.nom_fr == label)).limit(1)
    )
    obj = res.scalar_one_or_none()
    if obj:
        return obj

    # 2. Correspondance normalisée (gère accents, apostrophes, casse)
    label_norm = _normalize_name(label)
    if tous is None:
        tous = (await db.execute(select(RefPays))).scalars().all()
    for p in tous:
        if _normalize_name(p.nom_fr or "") == label_norm or _normalize_name(p.nom_cnuced or "") == label_norm:
            return p

    return None


async def _upsert_serie(db, ref_pays_id: int, nom_pays: str, direction: str, indicateur: str,
                        lignes: list[tuple[int, float | None]]) -> tuple[int, int]:
    """Upsert en masse d'une série : une lecture des années existantes (pour le
    rapport inséré/mis à jour) puis un seul INSERT … ON CONFLICT DO UPDATE sur
    l'index unique uq_ide_cnuced_serie (migration 115) — au lieu d'un SELECT +
    INSERT/UPDATE par année."""
    from sqlalchemy.dialects.postgresql import insert as pg_insert

    # Dédoublonner par année (la dernière valeur gagne) : ON CONFLICT interdit
    # de toucher deux fois la même ligne dans un même INSERT
    par_annee: dict[int, float | None] = {annee: valeur for annee, valeur in lignes}
    if not par_annee:
        return 0, 0
    annees = list(par_annee.keys())

    existants = set((await db.execute(
        select(IdeCnuced.annee).where(
            IdeCnuced.ref_pays_id == ref_pays_id,
            IdeCnuced.direction == direction,
            IdeCnuced.indicateur == indicateur,
            IdeCnuced.annee.in_(annees),
        )
    )).scalars().all())

    stmt = pg_insert(IdeCnuced).values([
        {"pays": nom_pays, "annee": annee, "direction": direction, "indicateur": indicateur,
         "valeur": valeur, "source": "CNUCED", "ref_pays_id": ref_pays_id}
        for annee, valeur in par_annee.items()
    ])
    stmt = stmt.on_conflict_do_update(
        index_elements=["ref_pays_id", "annee", "direction", "indicateur"],
        index_where=IdeCnuced.ref_pays_id.isnot(None),
        set_={"valeur": stmt.excluded.valeur, "pays": stmt.excluded.pays},
    )
    await db.execute(stmt)

    insere = sum(1 for a in annees if a not in existants)
    return insere, len(annees) - insere


async def _recalc_monde(db) -> None:
    """Recalcule les agrégats ide_cnuced_monde après une modification des
    données IDE : un UPDATE no-op sur ref_groupements déclenche le trigger
    sync_icm_on_groupement (migration 066), qui reconstruit les statistiques
    de chaque groupement — même logique que lors d'un changement de groupement,
    sans duplication de code."""
    from sqlalchemy import text
    await db.execute(text("UPDATE ref_groupements SET code = code"))


# ── GET /ide/sync-prod/config ─────────────────────────────────────────────────
# Indique si le relais des imports vers la production est configuré (env local).
@router.get("/sync-prod/config")
async def sync_prod_config():
    from app.core.config import get_settings
    s = get_settings()
    return {"configured": bool(s.PROD_SYNC_URL)}


# ── POST /ide/importer ────────────────────────────────────────────────────────
# Chaque zone accepte N fichiers (un par pays). Le pays est auto-détecté
# depuis la colonne A (Economy_Label) et mappé vers ref_pays.

# ── Garde-fou d'import : un fichier par zone, et un seul ─────────────────────
#
# Les imports IDE ont quatre zones de dépôt qui portent chacune une DIRECTION et
# un INDICATEUR : valeur entrante, valeur sortante, nombre entrant, nombre
# sortant. Deposer le meme classeur dans deux zones enregistre les memes
# valeurs sous deux directions differentes, et la plateforme affiche ensuite
# deux series rigoureusement identiques — « Ventes nettes » et « Achats nets »
# superposees au dollar pres, courbes comprises. Rien ne le signale : les
# chiffres sont plausibles, seulement faux.
#
# La comparaison porte sur l'empreinte du CONTENU, pas sur le nom : un fichier
# renomme reste le meme fichier. L'import est refuse en bloc avant toute
# ecriture, avec le nom des zones en conflit.
def _refuser_zones_identiques(lus: dict[str, list[tuple[str, bytes]]], libelles: dict[str, str]) -> None:
    from fastapi import HTTPException
    import hashlib
    vus: dict[str, tuple[str, str]] = {}       # empreinte → (zone, nom de fichier)
    for zone, fichiers in lus.items():
        for nom, contenu in fichiers:
            empreinte = hashlib.sha256(contenu).hexdigest()
            precedent = vus.get(empreinte)
            if precedent and precedent[0] != zone:
                zA, nomA = precedent
                raise HTTPException(422,
                    f"Le même fichier est déposé dans deux zones différentes : "
                    f"« {libelles.get(zA, zA)} » ({nomA}) et « {libelles.get(zone, zone)} » ({nom}). "
                    f"Chaque zone attend son propre tableau — sans quoi les deux séries "
                    f"seraient identiques dans la plateforme. Import annulé, rien n'a été enregistré.")
            vus.setdefault(empreinte, (zone, nom))


# Libellés des zones tels que l'administration les présente à l'opérateur.
_LIBELLES_ZONES = {
    "flux_entrant": "Valeur — entrants / ventes",
    "flux_sortant": "Valeur — sortants / achats",
    "stock_entrant": "Nombre (ou stock) — entrants / ventes",
    "stock_sortant": "Nombre (ou stock) — sortants / achats",
}


@router.post("/importer", status_code=200)
async def importer_ide(
    flux_entrant:  List[UploadFile] = File(default=[]),
    flux_sortant:  List[UploadFile] = File(default=[]),
    stock_entrant: List[UploadFile] = File(default=[]),
    stock_sortant: List[UploadFile] = File(default=[]),
    # Mode d'extraction : "annex" = Annex tables WIR (années en colonnes, défaut),
    # "series" = séries CNUCED historiques (Economy_Label | Year | Value).
    format_import: str = Form(default="series"),
    # Catégorie de données : détermine (direction, indicateur) de chaque zone.
    #   fluxstock  → flux/stock classiques (défaut, rétro-compatible)
    #   greenfield → projets annoncés   (greenfield_valeur / greenfield_nombre)
    #   fusion     → M&A transfrontières (ma_valeur / ma_nombre)
    categorie: str = Form(default="fluxstock"),
    # "1" = relayer les mêmes fichiers vers la production (si PROD_SYNC_* configuré)
    dupliquer_prod: str = Form(default=""),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    from fastapi import HTTPException

    # Zone de dépôt → (direction, indicateur) selon la catégorie. Les noms de
    # champs (flux_entrant…) sont conservés tels quels : seule l'interprétation
    # change (zone 1 = valeur entrant, zone 2 = valeur sortant, zone 3 = nombre
    # entrant, zone 4 = nombre sortant pour greenfield/fusion).
    MAPPINGS: dict[str, dict[str, tuple[str, str]]] = {
        "fluxstock": {
            "flux_entrant":  ("entrant", "flux"),  "flux_sortant":  ("sortant", "flux"),
            "stock_entrant": ("entrant", "stock"), "stock_sortant": ("sortant", "stock"),
        },
        "greenfield": {
            "flux_entrant":  ("entrant", "greenfield_valeur"), "flux_sortant":  ("sortant", "greenfield_valeur"),
            "stock_entrant": ("entrant", "greenfield_nombre"), "stock_sortant": ("sortant", "greenfield_nombre"),
        },
        "fusion": {
            "flux_entrant":  ("entrant", "ma_valeur"), "flux_sortant":  ("sortant", "ma_valeur"),
            "stock_entrant": ("entrant", "ma_nombre"), "stock_sortant": ("sortant", "ma_nombre"),
        },
    }
    mapping = MAPPINGS.get(categorie)
    if mapping is None:
        raise HTTPException(422, f"Catégorie inconnue : {categorie}")

    fichiers_par_zone = {
        "flux_entrant": flux_entrant, "flux_sortant": flux_sortant,
        "stock_entrant": stock_entrant, "stock_sortant": stock_sortant,
    }
    zones = {mapping[nom]: fichiers for nom, fichiers in fichiers_par_zone.items()}
    NOMS_ZONES = {di: nom for nom, di in mapping.items()}

    resultats:   dict[str, dict] = {}   # nom_pays → stats
    erreurs:     list[str]       = []   # erreurs techniques (lecture fichier)
    non_resolus: dict[str, int]  = {}   # label UNCTAD → nb_lignes non importées
    fichiers_bruts: list[tuple[str, str, bytes]] = []  # (zone, nom, contenu) pour le relais prod
    # Référentiel préchargé une fois pour la résolution normalisée des labels
    tous_pays = (await db.execute(select(RefPays))).scalars().all()

    # Les fichiers sont lus UNE fois — un UploadFile ne se relit pas — puis
    # controles avant la moindre ecriture.
    lus: dict[str, list[tuple[str, bytes]]] = {}
    for nom_zone, fichiers in fichiers_par_zone.items():
        for fichier in (fichiers or []):
            contenu = await lire_import(fichier)
            if contenu:
                lus.setdefault(nom_zone, []).append((fichier.filename or "fichier", contenu))
    _refuser_zones_identiques(lus, _LIBELLES_ZONES)

    for (direction, indicateur), _ in zones.items():
        for nom_fichier, contenu in lus.get(NOMS_ZONES[(direction, indicateur)], []):
            fichiers_bruts.append((NOMS_ZONES[(direction, indicateur)], nom_fichier, contenu))

            parseur = _parse_annex_file if format_import == "annex" else _parse_cnuced_file
            try:
                lignes_par_pays = parseur(contenu, nom_fichier)
            except Exception as e:
                erreurs.append(f"{nom_fichier}: erreur de lecture — {e}")
                continue

            if not lignes_par_pays:
                erreurs.append(f"{nom_fichier}: aucune ligne valide trouvée")
                continue

            for label, lignes in lignes_par_pays.items():
                pays_obj = await _resolve_ref_pays(db, label, tous_pays)
                if not pays_obj:
                    non_resolus[label] = non_resolus.get(label, 0) + len(lignes)
                    continue

                ins, maj = await _upsert_serie(db, pays_obj.id, pays_obj.nom_fr, direction, indicateur, lignes)
                nom = pays_obj.nom_fr
                if nom not in resultats:
                    resultats[nom] = {"ref_pays_id": pays_obj.id, "insere": 0, "mis_a_jour": 0}
                resultats[nom]["insere"] += ins
                resultats[nom]["mis_a_jour"] += maj

    if resultats:
        await _recalc_monde(db)  # tenir la vue Monde à jour automatiquement
    await db.flush()

    # Relais vers la production : renvoyer les mêmes fichiers à l'API de prod
    # (serveur → serveur, à travers son basic-auth) pour éviter le double import.
    prod: dict | None = None
    from app.core.config import get_settings
    settings = get_settings()
    if dupliquer_prod == "1" and settings.PROD_SYNC_URL and fichiers_bruts:
        import httpx
        try:
            files = [(zone, (nom, contenu)) for zone, nom, contenu in fichiers_bruts]
            auth = (settings.PROD_SYNC_USER, settings.PROD_SYNC_PASSWORD) if settings.PROD_SYNC_USER else None
            async with httpx.AsyncClient(timeout=300) as client:
                r = await client.post(
                    f"{settings.PROD_SYNC_URL.rstrip('/')}/ide/importer",
                    data={"format_import": format_import, "categorie": categorie},
                    files=files,
                    auth=auth,
                )
            if r.status_code == 200:
                d = r.json()
                nb = sum(p.get("insere", 0) + p.get("mis_a_jour", 0) for p in d.get("pays", []))
                prod = {"success": True, "nb_lignes": nb, "nb_pays": len(d.get("pays", [])),
                        "non_resolus": len(d.get("non_resolus", []))}
            else:
                prod = {"success": False, "detail": f"HTTP {r.status_code}"}
        except Exception as e:
            prod = {"success": False, "detail": str(e)}

    return {
        "pays": [
            {"pays": nom, "ref_pays_id": d["ref_pays_id"], "insere": d["insere"], "mis_a_jour": d["mis_a_jour"]}
            for nom, d in sorted(resultats.items())
        ],
        "erreurs": erreurs,
        "non_resolus": [
            {"label": label, "nb_lignes": nb}
            for label, nb in sorted(non_resolus.items())
        ],
        "prod": prod,
    }


# ── POST /ide/importer-secteurs ──────────────────────────────────────────────
# Import des Annex tables sectorielles : M&A 09-12 (ventes/achats × valeur/
# nombre) et Greenfield 15/18 (valeur/nombre, sans direction → « total »).
# Même format large que les tables pays ; résolution sur ide_secteurs.nom_en
# avec alias (les libellés varient légèrement selon les tables).

_SECTEUR_ALIAS = {
    "agriculture": "Agriculture, forestry and fishing",
    "wood and wood products": "Wood products",
    "non-metallic mineral products": "Other non-metallic mineral products",
}


@router.post("/importer-secteurs", status_code=200)
async def importer_ide_secteurs(
    flux_entrant:  List[UploadFile] = File(default=[]),
    flux_sortant:  List[UploadFile] = File(default=[]),
    stock_entrant: List[UploadFile] = File(default=[]),
    stock_sortant: List[UploadFile] = File(default=[]),
    categorie: str = Form(...),
    dupliquer_prod: str = Form(default=""),
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    from fastapi import HTTPException
    from app.models.ide import IdeSecteur, IdeCnucedSecteur

    MAPPINGS: dict[str, dict[str, tuple[str, str]]] = {
        "fusion": {
            "flux_entrant":  ("entrant", "ma_valeur"), "flux_sortant":  ("sortant", "ma_valeur"),
            "stock_entrant": ("entrant", "ma_nombre"), "stock_sortant": ("sortant", "ma_nombre"),
        },
        "greenfield": {
            "flux_entrant":  ("total", "greenfield_valeur"),
            "stock_entrant": ("total", "greenfield_nombre"),
        },
    }
    mapping = MAPPINGS.get(categorie)
    if mapping is None:
        raise HTTPException(422, f"Catégorie invalide pour le sectoriel : {categorie}")

    # Référentiel : index par nom_en normalisé (+ alias)
    secteurs = (await db.execute(select(IdeSecteur))).scalars().all()
    par_nom = {s.nom_en.strip().lower(): s for s in secteurs}
    for alias, officiel in _SECTEUR_ALIAS.items():
        cible = par_nom.get(officiel.strip().lower())
        if cible:
            par_nom[alias] = cible

    fichiers_par_zone = {
        "flux_entrant": flux_entrant, "flux_sortant": flux_sortant,
        "stock_entrant": stock_entrant, "stock_sortant": stock_sortant,
    }

    resultats: dict[str, dict] = {}
    erreurs:   list[str]       = []
    fichiers_bruts: list[tuple[str, str, bytes]] = []

    # Lecture unique — un UploadFile ne se relit pas — puis controle avant toute
    # ecriture : deux zones nourries du meme classeur donneraient deux series
    # identiques (ventes = achats), plausibles et fausses.
    lus: dict[str, list[tuple[str, bytes]]] = {}
    for zone, fichiers in fichiers_par_zone.items():
        for fichier in (fichiers or []):
            contenu = await lire_import(fichier)
            if contenu:
                lus.setdefault(zone, []).append((fichier.filename or "fichier", contenu))
    _refuser_zones_identiques(lus, _LIBELLES_ZONES)

    for zone, fichiers_lus in lus.items():
        di = mapping.get(zone)
        for nom_fichier, contenu in fichiers_lus:
            if di is None:
                erreurs.append(f"{nom_fichier}: zone inutilisée pour la catégorie {categorie}")
                continue
            fichiers_bruts.append((zone, nom_fichier, contenu))
            direction, indicateur = di

            try:
                lignes_par_label = _parse_annex_file(contenu, nom_fichier)
            except Exception as e:
                erreurs.append(f"{nom_fichier}: erreur de lecture — {e}")
                continue

            for label, lignes in lignes_par_label.items():
                low = label.strip().lower()
                if low == "total":
                    continue  # agrégat toutes branches
                sec = par_nom.get(low)
                if not sec:
                    erreurs.append(f"{nom_fichier}: secteur non reconnu — « {label} »")
                    continue
                # Upsert en masse sur uq_ide_cnuced_secteurs_serie (migration 115)
                from sqlalchemy.dialects.postgresql import insert as pg_insert
                par_annee = {annee: valeur for annee, valeur in lignes}
                annees = list(par_annee.keys())
                existants = set((await db.execute(
                    select(IdeCnucedSecteur.annee).where(
                        IdeCnucedSecteur.secteur_id == sec.id,
                        IdeCnucedSecteur.direction == direction,
                        IdeCnucedSecteur.indicateur == indicateur,
                        IdeCnucedSecteur.annee.in_(annees),
                    )
                )).scalars().all()) if annees else set()
                if annees:
                    stmt = pg_insert(IdeCnucedSecteur).values([
                        {"secteur_id": sec.id, "annee": annee, "direction": direction,
                         "indicateur": indicateur, "valeur": valeur}
                        for annee, valeur in par_annee.items()
                    ])
                    stmt = stmt.on_conflict_do_update(
                        index_elements=["secteur_id", "annee", "direction", "indicateur"],
                        set_={"valeur": stmt.excluded.valeur},
                    )
                    await db.execute(stmt)
                ins = sum(1 for a in annees if a not in existants)
                maj = len(annees) - ins
                cle = sec.nom_fr
                if cle not in resultats:
                    resultats[cle] = {"insere": 0, "mis_a_jour": 0}
                resultats[cle]["insere"] += ins
                resultats[cle]["mis_a_jour"] += maj

    await db.flush()

    # Relais vers la production (même mécanisme que l'import pays)
    prod: dict | None = None
    from app.core.config import get_settings
    settings = get_settings()
    if dupliquer_prod == "1" and settings.PROD_SYNC_URL and fichiers_bruts:
        import httpx
        try:
            files = [(zone, (nom, contenu)) for zone, nom, contenu in fichiers_bruts]
            auth = (settings.PROD_SYNC_USER, settings.PROD_SYNC_PASSWORD) if settings.PROD_SYNC_USER else None
            async with httpx.AsyncClient(timeout=300) as client:
                r = await client.post(
                    f"{settings.PROD_SYNC_URL.rstrip('/')}/ide/importer-secteurs",
                    data={"categorie": categorie},
                    files=files,
                    auth=auth,
                )
            if r.status_code == 200:
                d = r.json()
                nb = sum(p.get("insere", 0) + p.get("mis_a_jour", 0) for p in d.get("pays", []))
                prod = {"success": True, "nb_lignes": nb, "nb_pays": len(d.get("pays", [])),
                        "non_resolus": len(d.get("non_resolus", []))}
            else:
                prod = {"success": False, "detail": f"HTTP {r.status_code}"}
        except Exception as e:
            prod = {"success": False, "detail": str(e)}

    # Même forme de réponse que /ide/importer (le panneau admin est réutilisé ;
    # « pays » porte ici les secteurs/branches)
    return {
        "pays": [
            {"pays": nom, "ref_pays_id": 0, "insere": d["insere"], "mis_a_jour": d["mis_a_jour"]}
            for nom, d in sorted(resultats.items())
        ],
        "erreurs": erreurs,
        "non_resolus": [],
        "prod": prod,
    }


# ── GET /ide/cnuced-secteurs ─────────────────────────────────────────────────
# Données sectorielles pour la vue publique Secteurs.
@router.get("/cnuced-secteurs")
@en_cache("ide")
async def get_cnuced_secteurs(
    secteur_ids: Optional[str] = Query(None),   # ids séparés par des virgules
    annee_min:   Optional[int] = Query(None),
    annee_max:   Optional[int] = Query(None),
    annees:      Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    from app.models.ide import IdeSecteur, IdeCnucedSecteur
    q = select(IdeCnucedSecteur, IdeSecteur.nom_fr).join(IdeSecteur, IdeSecteur.id == IdeCnucedSecteur.secteur_id)
    if secteur_ids:
        ids = [int(x) for x in secteur_ids.split(",") if x.strip().isdigit()]
        if ids:
            q = q.where(IdeCnucedSecteur.secteur_id.in_(ids))
    if annees:
        liste = [int(a) for a in annees.split(",") if a.strip().isdigit()]
        if liste:
            q = q.where(IdeCnucedSecteur.annee.in_(liste))
    else:
        if annee_min: q = q.where(IdeCnucedSecteur.annee >= annee_min)
        if annee_max: q = q.where(IdeCnucedSecteur.annee <= annee_max)
    rows = (await db.execute(q.order_by(IdeCnucedSecteur.secteur_id, IdeCnucedSecteur.annee))).all()
    return [{"secteur_id": r.IdeCnucedSecteur.secteur_id, "secteur": r.nom_fr,
             "annee": r.IdeCnucedSecteur.annee, "direction": r.IdeCnucedSecteur.direction,
             "indicateur": r.IdeCnucedSecteur.indicateur,
             "valeur": float(r.IdeCnucedSecteur.valeur) if r.IdeCnucedSecteur.valeur is not None else None}
            for r in rows]


# ── POST /ide/associer-pays ──────────────────────────────────────────────────
# Enregistre un alias UNCTAD → ref_pays en mettant à jour nom_cnuced.
# Permet de résoudre manuellement les pays non reconnus lors d'un import.

@router.post("/associer-pays", status_code=200)
async def associer_pays(payload: dict, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from fastapi import HTTPException
    from app.models.shared import RefPays

    label   = (payload.get("label_cnuced") or "").strip()
    ref_id  = payload.get("ref_pays_id")

    if not label or not ref_id:
        raise HTTPException(400, "label_cnuced et ref_pays_id sont requis")

    res = await db.execute(select(RefPays).where(RefPays.id == int(ref_id)))
    p   = res.scalar_one_or_none()
    if not p:
        raise HTTPException(404, "Pays introuvable dans ref_pays")

    p.nom_cnuced = label
    await db.flush()
    return {"success": True, "nom_fr": p.nom_fr, "nom_cnuced": p.nom_cnuced}


# ── POST /ide/creer-pays-autre ────────────────────────────────────────────────
# Pour les libellés UNCTAD qui ne correspondent à aucun pays (« Multi-National »,
# entités historiques…) : crée une entrée ref_pays minimale (continent vide →
# groupe « Autre » dans les sélecteurs), sur le modèle des partenaires créés
# par l'import commerce. Les données sont ainsi importées au lieu d'être
# ignorées — sans fausser les totaux.

@router.post("/creer-pays-autre", status_code=200)
async def creer_pays_autre(payload: dict, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from fastapi import HTTPException
    from app.models.shared import RefPays

    label = (payload.get("label") or "").strip()
    if not label:
        raise HTTPException(400, "label requis")

    # Déjà résolu ? (exact ou normalisé) → renvoyer l'existant
    existant = await _resolve_ref_pays(db, label)
    if existant:
        if not existant.nom_cnuced:
            existant.nom_cnuced = label
            await db.flush()
        return {"success": True, "id": existant.id, "nom_fr": existant.nom_fr, "cree": False}

    p = RefPays(nom_fr=label, nom_cnuced=label, actif=False, origine="import_ide")
    db.add(p)
    await db.flush()
    return {"success": True, "id": p.id, "nom_fr": p.nom_fr, "cree": True}


# ── POST /ide/rafraichir ──────────────────────────────────────────────────────
# Fetch UNCTAD API pour tous les pays déjà importés. Nécessite les vars d'env
# UNCTAD_CLIENT_ID et UNCTAD_CLIENT_SECRET.
#
# API UNCTAD (OAuth2 client_credentials) :
#   POST https://unctadstat-user-api.unctad.org/token
#   GET  https://unctadstat-user-api.unctad.org/US.FdiFlowsStock/cur/Facts
#        ?$format=csv&culture=fr&$filter=Economy eq '{iso3}' and FlowType eq '{code}'

UNCTAD_TOKEN_URL = "https://unctadstat-user-api.unctad.org/token"
UNCTAD_DATA_URL  = "https://unctadstat-user-api.unctad.org/US.FdiFlowsStock/cur/Facts"

# Mapping code UNCTAD FlowType → (direction, indicateur)
UNCTAD_SERIES = [
    ("FDI_F_In",  "entrant", "flux"),
    ("FDI_F_Out", "sortant", "flux"),
    ("FDI_S_In",  "entrant", "stock"),
    ("FDI_S_Out", "sortant", "stock"),
]


async def _get_unctad_token(client_id: str, client_secret: str) -> str:
    import httpx
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(
            UNCTAD_TOKEN_URL,
            data={"grant_type": "client_credentials", "client_id": client_id, "client_secret": client_secret},
        )
        if not r.is_success:
            raise ValueError(f"HTTP {r.status_code} — réponse: {r.text[:500]}")
        return r.json()["access_token"]


async def _fetch_unctad_series(token: str, iso3: str, flow_type: str) -> bytes:
    import httpx
    async with httpx.AsyncClient(timeout=60) as client:
        r = await client.get(
            UNCTAD_DATA_URL,
            params={
                "$format": "csv",
                "culture":  "fr",
                "$filter":  f"Economy eq '{iso3}' and FlowType eq '{flow_type}'",
            },
            headers={"Authorization": f"Bearer {token}"},
        )
        r.raise_for_status()
        return r.content


async def _do_rafraichir(db_factory) -> dict:
    """Logique de refresh UNCTAD — appelée depuis la route ET le scheduler."""
    from app.core.database import AsyncSessionLocal
    from app.models.shared import RefPays
    from app.core.config import get_settings
    s = get_settings()
    client_id     = s.UNCTAD_CLIENT_ID
    client_secret = s.UNCTAD_CLIENT_SECRET
    if not client_id or not client_secret:
        return {"success": False, "erreur": "Variables UNCTAD_CLIENT_ID / UNCTAD_CLIENT_SECRET non configurées"}

    async with db_factory() as db:
        # Récupérer tous les pays déjà importés
        from sqlalchemy import distinct
        res = await db.execute(
            select(distinct(IdeCnuced.ref_pays_id)).where(IdeCnuced.ref_pays_id != None)
        )
        ref_pays_ids = [r[0] for r in res.fetchall()]

        if not ref_pays_ids:
            return {"success": True, "message": "Aucun pays importé", "pays": []}

        try:
            token = await _get_unctad_token(client_id, client_secret)
        except Exception as e:
            return {"success": False, "erreur": f"Authentification UNCTAD échouée : {e}"}

        resultats = []
        erreurs   = []

        for rpid in ref_pays_ids:
            rp = await db.execute(select(RefPays).where(RefPays.id == rpid))
            pays_obj = rp.scalar_one_or_none()
            if not pays_obj or not pays_obj.code_iso3:
                continue

            iso3    = pays_obj.code_iso3
            nom_fr  = pays_obj.nom_fr
            p_ins   = p_maj = 0

            for flow_type, direction, indicateur in UNCTAD_SERIES:
                try:
                    contenu     = await _fetch_unctad_series(token, iso3, flow_type)
                    lignes_dict = _parse_cnuced_file(contenu, f"{iso3}_{flow_type}.csv")
                    # Aplatir — on connaît déjà le pays pour le refresh
                    lignes = [item for items in lignes_dict.values() for item in items]
                    ins, maj = await _upsert_serie(db, rpid, nom_fr, direction, indicateur, lignes)
                    p_ins += ins
                    p_maj += maj
                except Exception as e:
                    erreurs.append(f"{nom_fr}/{flow_type}: {e}")

            resultats.append({"pays": nom_fr, "insere": p_ins, "mis_a_jour": p_maj})

        if resultats:
            await _recalc_monde(db)  # tenir la vue Monde à jour automatiquement
        await db.commit()
        return {"success": True, "pays": resultats, "erreurs": erreurs}


@router.post("/rafraichir", status_code=200)
async def rafraichir_ide(db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from app.core.database import AsyncSessionLocal
    return await _do_rafraichir(AsyncSessionLocal)


@router.get("/rafraichir/config")
async def rafraichir_config():
    """Indique si les credentials UNCTAD sont configurés."""
    from app.core.config import get_settings
    s = get_settings()
    ok = bool(s.UNCTAD_CLIENT_ID and s.UNCTAD_CLIENT_SECRET)
    return {"configured": ok}


# ── GET /ide/cnuced/stats ─────────────────────────────────────────────────────
@router.get("/cnuced/stats")
@en_cache("ide")
async def get_cnuced_stats(db: AsyncSession = Depends(get_db)):
    from sqlalchemy import func as sqlfunc, text
    from app.models.shared import RefPays

    res = await db.execute(
        select(
            IdeCnuced.ref_pays_id,
            IdeCnuced.pays,
            IdeCnuced.direction,
            IdeCnuced.indicateur,
            sqlfunc.min(IdeCnuced.annee).label("annee_min"),
            sqlfunc.max(IdeCnuced.annee).label("annee_max"),
            sqlfunc.count(IdeCnuced.id).label("nb"),
        )
        .where(IdeCnuced.ref_pays_id != None)
        .group_by(IdeCnuced.ref_pays_id, IdeCnuced.pays, IdeCnuced.direction, IdeCnuced.indicateur)
        .order_by(IdeCnuced.pays)
    )
    rows = res.fetchall()

    # Regrouper par pays
    pays_dict: dict = {}
    for row in rows:
        rpid = row.ref_pays_id
        if rpid not in pays_dict:
            pays_dict[rpid] = {
                "ref_pays_id": rpid,
                "pays": row.pays,
                "series": {},
            }
        key = f"{row.direction}_{row.indicateur}"
        pays_dict[rpid]["series"][key] = {
            "annee_min": row.annee_min,
            "annee_max": row.annee_max,
            "nb": row.nb,
        }

    # Enrichir avec code_iso2 (une seule requête IN)
    refs = {p.id: p for p in (await db.execute(
        select(RefPays).where(RefPays.id.in_(list(pays_dict.keys())))
    )).scalars().all()} if pays_dict else {}
    result = []
    for rpid, data in pays_dict.items():
        pays_obj = refs.get(rpid)
        result.append({
            "ref_pays_id": rpid,
            "pays": data["pays"],
            "code_iso2": pays_obj.code_iso2 if pays_obj else None,
            "series": data["series"],
        })

    result.sort(key=lambda x: x["pays"])
    return result


# ── DELETE /ide/cnuced/pays/:ref_pays_id ─────────────────────────────────────
@router.delete("/cnuced/pays/{ref_pays_id}", status_code=200)
async def supprimer_pays_ide(ref_pays_id: int, db: AsyncSession = Depends(get_db), current_user: dict = Depends(require_admin)):
    from fastapi import HTTPException
    from sqlalchemy import delete as sqldel
    res = await db.execute(
        select(IdeCnuced).where(IdeCnuced.ref_pays_id == ref_pays_id).limit(1)
    )
    if not res.scalar_one_or_none():
        raise HTTPException(404, "Aucune donnée IDE pour ce pays")
    result = await db.execute(
        sqldel(IdeCnuced).where(IdeCnuced.ref_pays_id == ref_pays_id)
    )
    await _recalc_monde(db)  # tenir la vue Monde à jour automatiquement
    await db.flush()
    return {"success": True, "supprime": result.rowcount}
