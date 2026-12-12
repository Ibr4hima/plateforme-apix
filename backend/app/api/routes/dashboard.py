import logging

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from typing import Optional
from app.core.database import get_db

router = APIRouter(prefix="/dashboard", tags=["dashboard"])
journal = logging.getLogger("apix.dashboard")

def rows(r):
    keys = list(r.keys())
    return [dict(zip(keys, row)) for row in r.fetchall()]

async def safe(db, query, params=None):
    """Le résultat d'une requête d'agrégat ; [] si elle échoue. L'échec est
    journalisé (il ne s'affichait que sur la sortie standard, et six requêtes
    sont restées cassées sans que personne le voie), et la transaction est
    annulée : sans quoi les requêtes suivantes de la même réponse échouaient
    à leur tour."""
    try:
        r = await db.execute(text(query), params or {})
        return rows(r)
    except Exception:
        journal.error("Requête du tableau de bord en échec", exc_info=True)
        await db.rollback()
        return []

# ── KPIs globaux ──────────────────────────────────────────────────────────────
@router.get("/stats")
async def get_kpis(db: AsyncSession = Depends(get_db)):
    try:
        r = await db.execute(text("""
            SELECT
              (SELECT COUNT(*) FROM entreprises_installees WHERE is_deleted=FALSE),
              (SELECT COUNT(*) FROM accords_traites      WHERE is_deleted=FALSE),
              (SELECT COUNT(*) FROM accords_traites      WHERE is_deleted=FALSE AND statut='en_vigueur'),
              (SELECT COUNT(*) FROM evenements           WHERE is_deleted=FALSE),
              (SELECT COUNT(*) FROM evenements           WHERE is_deleted=FALSE AND date_debut >= CURRENT_DATE),
              (SELECT COUNT(*) FROM prospects            WHERE is_deleted=FALSE),
              (SELECT COUNT(*) FROM projets              WHERE is_deleted=FALSE),
              (SELECT COUNT(*) FROM zones                WHERE is_deleted=FALSE),
              (SELECT COUNT(*) FROM poles_territoires),
              (SELECT COUNT(*) FROM zone_entreprises),
              -- Indicateurs Global (tableau de bord)
              (SELECT COUNT(*) FROM prospects p WHERE p.is_deleted=FALSE AND p.issue IS NULL
                 AND NOT EXISTS (SELECT 1 FROM prospect_echanges e WHERE e.prospect_id = p.id)),
              (SELECT COUNT(*) FROM prospects p WHERE p.is_deleted=FALSE AND p.issue IS NULL
                 AND EXISTS (SELECT 1 FROM prospect_echanges e WHERE e.prospect_id = p.id)),
              -- Durée de transformation moyenne (jours) : entreprises décidées à s'installer
              -- entre le tout premier contact (min date_echange) et la conclusion de l'accord
              (SELECT ROUND(AVG(diff))::int FROM (
                 SELECT (p.issue_conclu_le::date - MIN(e.date_echange)) AS diff
                 FROM prospects p
                 JOIN prospect_echanges e ON e.prospect_id = p.id
                 WHERE p.is_deleted=FALSE AND p.issue='installe' AND p.issue_conclu_le IS NOT NULL
                 GROUP BY p.id, p.issue_conclu_le
               ) s)
        """))
        k = r.fetchone()
        return {
            "entreprises_total":  k[0],
            "accords_total":      k[1],
            "accords_vigueur":    k[2],
            "evenements_total":   k[3],
            "evenements_a_venir": k[4],
            "prospects_total":    k[5],
            "projets_total":      k[6],
            # Plus d'intentions_total ni d'intentions_usd : les intentions
            # d'investissement n'ont jamais été saisies, leur table part à la
            # corbeille, et aucun écran ne lisait ces deux compteurs.
            "zones_total":        k[7],
            "poles_total":        k[8],
            "zone_ent_total":     k[9],
            # Indicateurs Global du tableau de bord
            "global_installees":  k[0],
            "global_ciblees":     k[10],
            "global_contactees":  k[11],
            "global_duree":       k[12],
        }
    except Exception:
        journal.error("Compteurs du tableau de bord en échec", exc_info=True)
        await db.rollback()
        return {}


# ── Distribution d'un indicateur par dimension (filtre du tableau de bord) ────
# Renvoie [{label, valeur}] pour alimenter les visualisations.
@router.get("/indicateur")
async def indicateur_distribution(
    dimension: str = Query(...),
    indicateur: str = Query(...),
    db: AsyncSession = Depends(get_db),
):
    # ── Dimension Pays : pays d'origine (siège) — clé étrangère simple ──
    if dimension == "pays":
        if indicateur == "installees":
            return await safe(db, """
                SELECT pa.nom_fr AS label, COUNT(*) AS valeur
                FROM entreprises_installees e
                JOIN ref_pays pa ON pa.id = e.siege_pays_id
                WHERE e.is_deleted = FALSE AND e.siege_pays_id IS NOT NULL
                GROUP BY pa.nom_fr
                ORDER BY valeur DESC, pa.nom_fr
            """)
        if indicateur in ("ciblees", "contactees"):
            ex = "NOT EXISTS" if indicateur == "ciblees" else "EXISTS"
            return await safe(db, f"""
                SELECT pa.nom_fr AS label, COUNT(*) AS valeur
                FROM prospects p
                JOIN ref_pays pa ON pa.id = p.siege_id
                WHERE p.is_deleted = FALSE AND p.siege_id IS NOT NULL
                  AND p.issue IS NULL
                  AND {ex} (SELECT 1 FROM prospect_echanges e WHERE e.prospect_id = p.id)
                GROUP BY pa.nom_fr
                ORDER BY valeur DESC, pa.nom_fr
            """)
        return []

    # Dimension → table de référence + colonne tableau d'ids sur prospects
    DIM = {
        "secteurs":  ("ref_secteurs",  "secteur_ids"),
        "branches":  ("ref_branches",  "branche_ids"),
        "activites": ("ref_activites", "activite_ids"),
    }
    if dimension not in DIM:
        return []
    ref_table, col = DIM[dimension]

    # Entreprises installées : répartition depuis la table entreprises_installees.
    # Une entreprise spécialisée dans plusieurs secteurs est comptée dans chacun.
    if indicateur == "installees":
        return await safe(db, f"""
            SELECT r.nom AS label, COUNT(DISTINCT e.id) AS valeur
            FROM entreprises_installees e
            JOIN LATERAL unnest(e.{col}) sid ON TRUE
            JOIN {ref_table} r ON r.id = sid
            WHERE e.is_deleted = FALSE
              AND array_length(e.{col}, 1) > 0
            GROUP BY r.nom
            ORDER BY valeur DESC, r.nom
        """)

    # Indicateurs basés sur les prospects (ciblées / en contact)
    if indicateur == "ciblees":
        pfilter = "p.issue IS NULL AND NOT EXISTS (SELECT 1 FROM prospect_echanges e WHERE e.prospect_id = p.id)"
    elif indicateur == "contactees":
        pfilter = "p.issue IS NULL AND EXISTS (SELECT 1 FROM prospect_echanges e WHERE e.prospect_id = p.id)"
    else:
        # duree / taux : à définir
        return []

    return await safe(db, f"""
        SELECT r.nom AS label, COUNT(DISTINCT p.id) AS valeur
        FROM prospects p
        JOIN LATERAL unnest(p.{col}) sid ON TRUE
        JOIN {ref_table} r ON r.id = sid
        WHERE p.is_deleted = FALSE
          AND array_length(p.{col}, 1) > 0
          AND {pfilter}
        GROUP BY r.nom
        ORDER BY valeur DESC, r.nom
    """)


# ════════════════════════════════════════════════════════════════════════════════
# ENDPOINTS PARAMÈTRES (pour les selects cascadés de la sidebar)
# ════════════════════════════════════════════════════════════════════════════════

@router.get("/params/types-zones")
async def param_types_zones(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT DISTINCT type_zone FROM zones WHERE is_deleted=FALSE AND type_zone IS NOT NULL
        ORDER BY type_zone
    """)

@router.get("/params/zones-par-type")
async def param_zones_par_type(type_zone: str = Query(...), db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT id, nom_zone FROM zones
        WHERE is_deleted=FALSE AND type_zone = :type_zone
        ORDER BY nom_zone
    """, {"type_zone": type_zone})

@router.get("/params/secteurs")
async def param_secteurs(db: AsyncSession = Depends(get_db)):
    return await safe(db, "SELECT id, nom FROM ref_secteurs ORDER BY nom")

@router.get("/params/regions")
async def param_regions(db: AsyncSession = Depends(get_db)):
    return await safe(db, "SELECT id, nom FROM ref_regions ORDER BY nom")

# ════════════════════════════════════════════════════════════════════════════════
# ENDPOINTS VISUALISATIONS
# ════════════════════════════════════════════════════════════════════════════════

@router.get("/viz/entreprises-par-secteur")
async def viz_ent_secteur(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT s.nom as label, COUNT(DISTINCT e.id) as valeur
        FROM entreprises_installees e
        JOIN LATERAL unnest(e.secteur_ids) sid ON TRUE
        JOIN ref_secteurs s ON s.id = sid
        WHERE e.is_deleted=FALSE AND array_length(e.secteur_ids,1) > 0
        GROUP BY s.nom ORDER BY valeur DESC
    """)

@router.get("/viz/entreprises-en-zone-par-secteur")
async def viz_ent_zone_secteur(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT s.nom as label, COUNT(DISTINCT ze.entreprise_id) as valeur
        FROM zone_entreprises ze
        JOIN entreprises_installees e ON e.id = ze.entreprise_id AND e.is_deleted=FALSE
        JOIN LATERAL unnest(e.secteur_ids) sid ON TRUE
        JOIN ref_secteurs s ON s.id = sid
        GROUP BY s.nom ORDER BY valeur DESC
    """)

@router.get("/viz/entreprises-par-branche")
async def viz_ent_branche(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT b.nom as label, COUNT(DISTINCT e.id) as valeur
        FROM entreprises_installees e
        JOIN LATERAL unnest(e.branche_ids) bid ON TRUE
        JOIN ref_branches b ON b.id = bid
        WHERE e.is_deleted=FALSE AND array_length(e.branche_ids,1) > 0
        GROUP BY b.nom ORDER BY valeur DESC LIMIT 20
    """)

@router.get("/viz/branches-par-secteur")
async def viz_branches_secteur(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT s.nom as secteur, b.nom as branche, COUNT(DISTINCT e.id) as valeur
        FROM entreprises_installees e
        JOIN LATERAL unnest(e.branche_ids) bid ON TRUE
        JOIN ref_branches b ON b.id = bid
        JOIN ref_secteurs s ON s.id = b.secteur_id
        WHERE e.is_deleted=FALSE AND array_length(e.branche_ids,1) > 0
        GROUP BY s.nom, b.nom ORDER BY s.nom, valeur DESC
    """)

@router.get("/viz/entreprises-par-activite")
async def viz_ent_activite(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT a.nom as label, COUNT(DISTINCT e.id) as valeur
        FROM entreprises_installees e
        JOIN LATERAL unnest(e.activite_ids) aid ON TRUE
        JOIN ref_activites a ON a.id = aid
        WHERE e.is_deleted=FALSE AND array_length(e.activite_ids,1) > 0
        GROUP BY a.nom ORDER BY valeur DESC LIMIT 20
    """)

@router.get("/viz/entreprises-par-region")
async def viz_ent_region(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT r.nom as label, COUNT(e.id) as valeur
        FROM entreprises_installees e
        JOIN ref_regions r ON r.id = e.region_id
        WHERE e.is_deleted=FALSE AND e.region_id IS NOT NULL
        GROUP BY r.nom ORDER BY valeur DESC
    """)

@router.get("/viz/region-densite")
async def viz_region_densite(db: AsyncSession = Depends(get_db)):
    # Densité = entreprises installées / superficie (km²) par région.
    return await safe(db, """
        SELECT r.nom AS label,
               COUNT(e.id) AS valeur,
               r.superficie AS superficie,
               CASE WHEN r.superficie > 0
                    THEN COUNT(e.id)::numeric / r.superficie
                    ELSE 0 END AS densite
        FROM ref_regions r
        LEFT JOIN entreprises_installees e ON e.region_id = r.id AND e.is_deleted = FALSE
        GROUP BY r.nom, r.superficie
        ORDER BY densite DESC
    """)

@router.get("/viz/region-stats")
async def viz_region_stats(db: AsyncSession = Depends(get_db)):
    # LES ENTREPRISES PUBLIÉES SEULEMENT : ce décompte alimente la carte du
    # territoire des pages publiques (fiches des régions et des pôles). Il doit
    # rendre le nombre que la liste publique des entreprises montre pour la
    # même région – une entreprise non publiée n'y figure pas, elle ne doit
    # pas non plus gonfler le total de sa région.
    return await safe(db, """
        SELECT r.nom as region,
               COUNT(DISTINCT e.id) as total,
               COUNT(CASE WHEN s.code = 'S1' THEN 1 END) as primaire,
               COUNT(CASE WHEN s.code = 'S2' THEN 1 END) as secondaire,
               COUNT(CASE WHEN s.code = 'S3' THEN 1 END) as tertiaire
        FROM ref_regions r
        LEFT JOIN entreprises_installees e ON e.region_id = r.id AND e.is_deleted=FALSE
                                          AND e.est_publie = TRUE
        LEFT JOIN LATERAL unnest(e.secteur_ids) sid ON TRUE
        LEFT JOIN ref_secteurs s ON s.id = sid
        WHERE r.id IS NOT NULL
        GROUP BY r.nom
        HAVING COUNT(DISTINCT e.id) > 0
        ORDER BY r.nom
    """)

@router.get("/viz/entreprises-par-departement")
async def viz_ent_dept(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT d.nom as label, COUNT(e.id) as valeur
        FROM entreprises_installees e
        JOIN ref_departements d ON d.id = e.departement_id
        WHERE e.is_deleted=FALSE AND e.departement_id IS NOT NULL
        GROUP BY d.nom ORDER BY valeur DESC LIMIT 20
    """)

@router.get("/viz/entreprises-dept-par-region")
async def viz_ent_dept_region(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT r.nom as region, d.nom as departement, COUNT(e.id) as valeur
        FROM entreprises_installees e
        JOIN ref_departements d ON d.id = e.departement_id
        JOIN ref_regions r ON r.id = e.region_id
        WHERE e.is_deleted=FALSE AND e.departement_id IS NOT NULL AND e.region_id IS NOT NULL
        GROUP BY r.nom, d.nom ORDER BY r.nom, valeur DESC
    """)

@router.get("/viz/entreprises-par-forme")
async def viz_ent_forme(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT COALESCE(NULLIF(TRIM(forme_juridique),''),'Non renseignée') as label,
               COUNT(*) as valeur
        FROM entreprises_installees WHERE is_deleted=FALSE
        GROUP BY label ORDER BY valeur DESC
    """)

@router.get("/viz/entreprises-par-annee")
async def viz_ent_annee(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT EXTRACT(YEAR FROM date_creation)::int as label, COUNT(*) as valeur
        FROM entreprises_installees
        WHERE is_deleted=FALSE AND date_creation IS NOT NULL
          AND EXTRACT(YEAR FROM date_creation) >= 1990
        GROUP BY label ORDER BY label
    """)

@router.get("/viz/entreprises-par-pays")
async def viz_ent_pays(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT p.nom_fr as label, COUNT(e.id) as valeur
        FROM entreprises_installees e
        JOIN ref_pays p ON p.id = e.siege_pays_id
        WHERE e.is_deleted=FALSE AND e.siege_pays_id IS NOT NULL
        GROUP BY p.nom_fr ORDER BY valeur DESC LIMIT 20
    """)

@router.get("/viz/entreprises-dans-zone")
async def viz_ent_dans_zone(
    zone_id: Optional[str] = Query(None, description="identifiant de la zone, ex. ZES-1"),
    type_zone: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db)
):
    if zone_id:
        return await safe(db, """
            SELECT z.nom_zone as label, COUNT(ze.id) as valeur
            FROM zones z
            LEFT JOIN zone_entreprises ze ON ze.zone_id = z.id
            WHERE z.id = :zone_id AND z.is_deleted=FALSE
            GROUP BY z.nom_zone
        """, {"zone_id": zone_id})
    elif type_zone:
        return await safe(db, """
            SELECT z.nom_zone as label, COUNT(ze.id) as valeur
            FROM zones z
            LEFT JOIN zone_entreprises ze ON ze.zone_id = z.id
            WHERE z.type_zone = :type_zone AND z.is_deleted=FALSE
            GROUP BY z.nom_zone ORDER BY valeur DESC
        """, {"type_zone": type_zone})
    else:
        return await safe(db, """
            SELECT z.nom_zone as label, COUNT(ze.id) as valeur
            FROM zones z LEFT JOIN zone_entreprises ze ON ze.zone_id = z.id
            WHERE z.is_deleted=FALSE
            GROUP BY z.nom_zone ORDER BY valeur DESC
        """)

@router.get("/viz/entreprises-dans-secteur")
async def viz_ent_dans_secteur(secteur_id: Optional[int] = Query(None), db: AsyncSession = Depends(get_db)):
    if secteur_id:
        return await safe(db, """
            SELECT COALESCE(NULLIF(TRIM(e.nom),''),'Sans nom') as label, 1 as valeur
            FROM entreprises_installees e
            WHERE e.is_deleted=FALSE AND :secteur_id = ANY(e.secteur_ids)
            ORDER BY e.nom, e.id LIMIT 50
        """, {"secteur_id": secteur_id})
    return []

# ── Zones ─────────────────────────────────────────────────────────────────────
@router.get("/viz/zones-par-type")
async def viz_zones_type(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT type_zone as label, COUNT(*) as valeur
        FROM zones WHERE is_deleted=FALSE
        GROUP BY type_zone ORDER BY valeur DESC
    """)

@router.get("/viz/zones-superficie")
async def viz_zones_superficie(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT type_zone as label, COALESCE(SUM(superficie),0)::float as valeur
        FROM zones WHERE is_deleted=FALSE
        GROUP BY type_zone ORDER BY valeur DESC
    """)

@router.get("/viz/zones-par-region")
async def viz_zones_region(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT r.nom as label, COUNT(z.id) as valeur
        FROM zones z JOIN ref_regions r ON r.id = z.region_id
        WHERE z.is_deleted=FALSE AND z.region_id IS NOT NULL
        GROUP BY r.nom ORDER BY valeur DESC
    """)

@router.get("/viz/zones-statut-entreprises")
async def viz_zones_statut(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT COALESCE(ze.statut,'inconnu') as label, COUNT(*) as valeur
        FROM zone_entreprises ze
        JOIN zones z ON z.id = ze.zone_id AND z.is_deleted=FALSE
        GROUP BY ze.statut ORDER BY valeur DESC
    """)

@router.get("/viz/poles-par-region")
async def viz_poles_region(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT COALESCE(r.nom,'Non renseignée') as label, COUNT(DISTINCT pt.id) as valeur
        FROM poles_territoires pt
        LEFT JOIN ref_regions r ON r.id = ANY(pt.region_ids)
        GROUP BY r.nom ORDER BY valeur DESC
    """)

@router.get("/viz/detail-zone")
async def viz_detail_zone(zone_id: Optional[str] = Query(None, description="identifiant de la zone, ex. ZES-1"),
                          db: AsyncSession = Depends(get_db)):
    if not zone_id:
        return []
    return await safe(db, """
        SELECT s.nom as label, COUNT(DISTINCT e.id) as valeur
        FROM zone_entreprises ze
        JOIN entreprises_installees e ON e.id = ze.entreprise_id AND e.is_deleted=FALSE
        JOIN LATERAL unnest(e.secteur_ids) sid ON TRUE
        JOIN ref_secteurs s ON s.id = sid
        WHERE ze.zone_id = :zone_id
        GROUP BY s.nom ORDER BY valeur DESC
    """, {"zone_id": zone_id})

# ── Croisements ───────────────────────────────────────────────────────────────
@router.get("/viz/entreprises-par-zone-eco")
async def viz_ent_zone_eco(db: AsyncSession = Depends(get_db)):
    # Grouped bar : groupe = type de zone, sous-groupe = zone, valeur = entreprises installées
    return await safe(db, """
        SELECT z.type_zone AS groupe, z.nom_zone AS label,
               COUNT(ze.id) FILTER (WHERE ze.statut = 'installee') AS valeur
        FROM zones z
        LEFT JOIN zone_entreprises ze ON ze.zone_id = z.id
        WHERE z.is_deleted = FALSE
        GROUP BY z.type_zone, z.nom_zone
        ORDER BY z.type_zone, valeur DESC, z.nom_zone
    """)

@router.get("/viz/crois-entreprises-par-zone")
async def viz_crois_ent_zone(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT z.nom_zone as label, COUNT(ze.id) as valeur
        FROM zones z LEFT JOIN zone_entreprises ze ON ze.zone_id = z.id
        WHERE z.is_deleted=FALSE
        GROUP BY z.nom_zone ORDER BY valeur DESC
    """)

@router.get("/viz/crois-region")
async def viz_crois_region(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT r.nom as label,
               COUNT(DISTINCT e.id) as valeur,
               COUNT(DISTINCT z.id) as zones,
               COUNT(DISTINCT pt.id) as poles
        FROM ref_regions r
        LEFT JOIN entreprises_installees e ON e.region_id = r.id AND e.is_deleted=FALSE
        LEFT JOIN zones z ON z.region_id = r.id AND z.is_deleted=FALSE
        LEFT JOIN poles_territoires pt ON r.id = ANY(pt.region_ids)
        GROUP BY r.nom
        HAVING COUNT(DISTINCT e.id) > 0 OR COUNT(DISTINCT z.id) > 0 OR COUNT(DISTINCT pt.id) > 0
        ORDER BY valeur DESC
    """)

@router.get("/viz/crois-secteur-zone")
async def viz_crois_secteur_zone(db: AsyncSession = Depends(get_db)):
    return await safe(db, """
        SELECT s.nom as label, z.type_zone as groupe, COUNT(DISTINCT ze.entreprise_id) as valeur
        FROM zone_entreprises ze
        JOIN zones z ON z.id = ze.zone_id AND z.is_deleted=FALSE
        JOIN entreprises_installees e ON e.id = ze.entreprise_id AND e.is_deleted=FALSE
        JOIN LATERAL unnest(e.secteur_ids) sid ON TRUE
        JOIN ref_secteurs s ON s.id = sid
        GROUP BY s.nom, z.type_zone ORDER BY valeur DESC
    """)
