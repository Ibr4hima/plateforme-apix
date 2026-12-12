#!/usr/bin/env bash
# =============================================================================
# Audit de la base de PRODUCTION, en LECTURE SEULE.
#
# Pour chaque table : lignes, taille, activité (lectures et écritures comptées
# par PostgreSQL), colonnes vides, constantes ou partiellement remplies ; puis
# les contrôles de cohérence : identifiants orphelins, hiérarchie secteur /
# branche / activité, séquences en retard, index jamais utilisés, doublons,
# relations stockées deux fois ; enfin, ce que le nettoyage a mis dans la
# corbeille. La requête tourne dans une transaction déclarée READ ONLY puis
# annulée : rien ne peut être écrit. Des prospects, il ne sort que des
# identifiants numériques.
#
# Depuis son Mac, dans le dossier du dépôt — le script part par SSH, rien à
# publier avant, et le résultat arrive dans le presse-papiers :
#     ssh -i ~/.ssh/apix_demo root@demo-plateforme-apix.com 'bash -s' < scripts/audit_bdd.sh | pbcopy
# Ou sur le serveur :
#     bash /opt/apix/scripts/audit_bdd.sh
# =============================================================================
set -euo pipefail

# Le dossier du dépôt sur le serveur : celui du script s'il y est, sinon
# /opt/apix (cas du « bash -s », où le script arrive par l'entrée standard).
racine="$(cd "$(dirname "$0")/.." 2>/dev/null && pwd || true)"
[ -n "$racine" ] && [ -f "$racine/.env.prod" ] || racine="${APIX_DIR:-/opt/apix}"
cd "$racine"
set -a; source .env.prod; set +a
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod"

requete() {
cat <<'SQL'
BEGIN TRANSACTION READ ONLY;
WITH t AS (
  SELECT c.oid, c.relname AS tbl FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'spatial_ref_sys'
), cols AS (
  SELECT t.tbl, a.attnum, a.attname, format_type(a.atttypid, a.atttypmod) AS typ
  FROM t JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
), q AS (
  SELECT tbl, format('SELECT count(*) AS n, %s FROM public.%I', string_agg(
      format('count(CASE WHEN btrim(%I::text) NOT IN (%L, %L, %L) THEN 1 END) AS r%s, count(DISTINCT %I::text) AS d%s, left(min(%I::text), 40) AS m%s',
             attname, '', '{}', '[]', attnum, attname, attnum, attname, attnum)
      || CASE WHEN attname IN ('created_at','updated_at','cree_le','modifie_le','importe_le','enregistre_le','decide_le','supprime_le','valide_le','termine_le','date_changement','dernier_echec')
              THEN format(', max(%I)::date::text AS x%s', attname, attnum) ELSE '' END, ', '), tbl) AS sql
  FROM cols GROUP BY tbl
), v AS (
  SELECT c.tbl, c.attname, c.attnum, c.typ,
    ((xpath('/row/n/text()', x.doc))[1])::text::bigint AS n,
    ((xpath('/row/r' || c.attnum || '/text()', x.doc))[1])::text::bigint AS r,
    ((xpath('/row/d' || c.attnum || '/text()', x.doc))[1])::text::bigint AS d,
    replace(replace(replace(((xpath('/row/m' || c.attnum || '/text()', x.doc))[1])::text, '&lt;', '<'), '&gt;', '>'), '&amp;', '&') AS m,
    ((xpath('/row/x' || c.attnum || '/text()', x.doc))[1])::text AS dt
  FROM cols c JOIN (SELECT tbl, query_to_xml(sql, false, true, '') AS doc FROM q) x ON x.tbl = c.tbl
), par_table AS (
  SELECT 'table' AS rubrique, v.tbl AS objet, max(v.n) AS nombre,
    concat_ws(' · ',
      pg_size_pretty(pg_total_relation_size(('public.' || quote_ident(v.tbl))::regclass)),
      (SELECT 'lue ' || (coalesce(s.seq_scan, 0) + coalesce(s.idx_scan, 0)) || ' fois, ' || (s.n_tup_ins + s.n_tup_upd + s.n_tup_del) || ' écritures'
         FROM pg_stat_user_tables s WHERE s.schemaname = 'public' AND s.relname = v.tbl),
      'activité ' || max(v.dt),
      'VIDES : ' || string_agg(v.attname, ', ' ORDER BY v.attnum) FILTER (WHERE v.n > 0 AND v.r = 0),
      'CONSTANTES : ' || string_agg(v.attname || '=' || coalesce(v.m, '∅'), ' | ' ORDER BY v.attnum)
          FILTER (WHERE v.n > 1 AND v.r > 0 AND v.d = 1 AND v.attname <> 'id' AND v.typ NOT LIKE 'timestamp%' AND v.typ <> 'date'),
      'PARTIELLES : ' || string_agg(v.attname || ' ' || round(100.0 * v.r / v.n) || '%', ', ' ORDER BY v.attnum) FILTER (WHERE v.n > 0 AND v.r > 0 AND v.r < v.n)
    ) AS detail
  FROM v GROUP BY v.tbl
), liens(tbl, col, cible, tableau) AS (VALUES
  ('zones','region_id','ref_regions',false), ('zones','departement_id','ref_departements',false),
  ('zones','arrondissement_id','ref_arrondissements',false), ('projets','porteur_projet_id','porteurs_projets',false),
  ('prospects','agent_id','users',false), ('avantages_incitations','secteur_id','ref_secteurs',false),
  ('avantages_incitations','branche_id','ref_branches',false), ('avantages_incitations','activite_id','ref_activites',false),
  ('zones','entreprise_ids','entreprises_installees',true), ('poles_territoires','entreprise_ids','entreprises_installees',true),
  ('poles_territoires','region_ids','ref_regions',true), ('ref_groupements','pays_ids','ref_pays',true),
  ('accords_traites','parties_pays_ids','ref_pays',true), ('evenements','pays_invites_ids','ref_pays',true),
  ('projets','points_focaux_ids','projets_points_focaux',true),
  ('prospects','objet_intentions_secteur_ids','ref_secteurs',true), ('prospects','objet_intentions_branche_ids','ref_branches',true),
  ('prospects','objet_intentions_activite_ids','ref_activites',true), ('prospects','objet_adequation_secteur_ids','ref_secteurs',true),
  ('prospects','objet_adequation_branche_ids','ref_branches',true), ('prospects','objet_adequation_activite_ids','ref_activites',true)
), triples(tbl) AS (VALUES ('accords_traites'),('entreprises_installees'),('evenements'),('potentialites'),('projets'),('prospects'),('zones')
), tous_liens AS (
  SELECT * FROM liens
  UNION ALL SELECT tbl, 'secteur_ids', 'ref_secteurs', true FROM triples
  UNION ALL SELECT tbl, 'branche_ids', 'ref_branches', true FROM triples
  UNION ALL SELECT tbl, 'activite_ids', 'ref_activites', true FROM triples
), dyn_src AS (
  SELECT 'orphelins ' || tbl || '.' || col || ' → ' || cible AS controle, query_to_xml(CASE WHEN tableau
      THEN format('SELECT count(DISTINCT s.id) AS n, string_agg(DISTINCT u::text, %L) AS d FROM public.%I s CROSS JOIN LATERAL unnest(s.%I) u WHERE u IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.%I c WHERE c.id = u)', ',', tbl, col, cible)
      ELSE format('SELECT count(*) AS n, string_agg(DISTINCT s.%I::text, %L) AS d FROM public.%I s WHERE s.%I IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.%I c WHERE c.id = s.%I)', col, ',', tbl, col, cible, col) END,
      false, true, '') AS doc
  FROM tous_liens WHERE to_regclass('public.' || tbl) IS NOT NULL AND to_regclass('public.' || cible) IS NOT NULL
  UNION ALL
  SELECT 'hiérarchie ' || tbl || ' : activité sans sa branche (n), branche sans son secteur (m)', query_to_xml(format(
      'SELECT count(*) FILTER (WHERE a) AS n, string_agg(id::text, %L) FILTER (WHERE a OR b) AS d, count(*) FILTER (WHERE b) AS m FROM ('
      || 'SELECT s.id, EXISTS (SELECT 1 FROM unnest(s.activite_ids) x JOIN public.ref_activites ra ON ra.id = x WHERE NOT (ra.branche_id = ANY(s.branche_ids))) AS a, '
      || 'EXISTS (SELECT 1 FROM unnest(s.branche_ids) x JOIN public.ref_branches rb ON rb.id = x WHERE NOT (rb.secteur_id = ANY(s.secteur_ids))) AS b FROM public.%I s) q', ',', tbl),
      false, true, '')
  FROM triples
  UNION ALL
  SELECT 'lignes supprimées (is_deleted) dans ' || c.relname,
    query_to_xml(format('SELECT count(*) FILTER (WHERE is_deleted) AS n, %L || count(*)::text AS d FROM public.%I', 'sur ', c.relname), false, true, '')
  FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
  WHERE ns.nspname = 'public' AND c.relkind = 'r'
    AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'is_deleted' AND NOT a.attisdropped)
  UNION ALL
  SELECT 'séquence en retard sur ' || c.relname || '.' || a.attname,
    query_to_xml(format('SELECT CASE WHEN max(%I) > (SELECT last_value FROM %s) THEN 1 ELSE 0 END AS n, max(%I)::text || %L || (SELECT last_value FROM %s)::text AS d FROM public.%I',
      a.attname, pg_get_serial_sequence(quote_ident(c.relname), a.attname), a.attname, ' > ', pg_get_serial_sequence(quote_ident(c.relname), a.attname), c.relname), false, true, '')
  FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE ns.nspname = 'public' AND c.relkind = 'r' AND pg_get_serial_sequence(quote_ident(c.relname), a.attname) IS NOT NULL
), dyn AS (
  SELECT 'contrôle' AS rubrique, controle AS objet, ((xpath('/row/n/text()', doc))[1])::text::bigint AS nombre,
    left(coalesce(replace(replace(replace(((xpath('/row/d/text()', doc))[1])::text, '&lt;', '<'), '&gt;', '>'), '&amp;', '&'), '')
         || coalesce(' | m = ' || nullif(((xpath('/row/m/text()', doc))[1])::text, '0'), ''), 300) AS detail
  FROM dyn_src
), doublons AS (
  SELECT 'doublons entreprises_installees (nom)' AS objet, count(*) AS nombre, left(string_agg(x, ' • '), 300) AS detail
    FROM (SELECT min(nom) || ' ×' || count(*) x FROM entreprises_installees WHERE NOT is_deleted GROUP BY lower(regexp_replace(btrim(nom), '\s+', ' ', 'g')) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons prospects (nom) — ids seulement', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT string_agg(id::text, ',') x FROM prospects WHERE NOT is_deleted GROUP BY lower(regexp_replace(btrim(nom), '\s+', ' ', 'g')) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons zones (nom_zone)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT min(nom_zone) || ' ×' || count(*) x FROM zones WHERE NOT is_deleted GROUP BY lower(btrim(nom_zone)) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons projets (titre)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT min(titre_projet) || ' ×' || count(*) x FROM projets WHERE NOT is_deleted GROUP BY lower(btrim(titre_projet)) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons potentialites (titre)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT min(titre) || ' ×' || count(*) x FROM potentialites WHERE NOT is_deleted GROUP BY lower(btrim(titre)) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons accords_traites (titre)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT min(titre) || ' ×' || count(*) x FROM accords_traites WHERE NOT is_deleted GROUP BY lower(btrim(titre)) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons evenements (nom + date)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT min(nom_event) || ' ×' || count(*) x FROM evenements WHERE NOT is_deleted GROUP BY lower(btrim(nom_event)), date_debut HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons ref_pays (nom_fr)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT min(nom_fr) x FROM ref_pays GROUP BY lower(btrim(nom_fr)) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons ref_secteurs / branches / activites (code ou nom)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT 'secteur ' || min(nom) x FROM ref_secteurs GROUP BY lower(btrim(nom)) HAVING count(*) > 1
          UNION ALL SELECT 'secteur code ' || code FROM ref_secteurs GROUP BY code HAVING count(*) > 1
          UNION ALL SELECT 'branche code ' || code FROM ref_branches GROUP BY code HAVING count(*) > 1
          UNION ALL SELECT 'branche ' || min(nom) FROM ref_branches GROUP BY secteur_id, lower(btrim(nom)) HAVING count(*) > 1
          UNION ALL SELECT 'activité code ' || code FROM ref_activites GROUP BY code HAVING count(*) > 1
          UNION ALL SELECT 'activité ' || min(nom) FROM ref_activites GROUP BY branche_id, lower(btrim(nom)) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons ref_regions / departements / arrondissements (nom)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT 'région ' || min(nom) x FROM ref_regions GROUP BY lower(btrim(nom)) HAVING count(*) > 1
          UNION ALL SELECT 'département ' || min(nom) FROM ref_departements GROUP BY region_id, lower(btrim(nom)) HAVING count(*) > 1
          UNION ALL SELECT 'arrondissement ' || min(nom) FROM ref_arrondissements GROUP BY departement_id, lower(btrim(nom)) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons fdi_entreprises (nom_normalise)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT min(nom) || ' ×' || count(*) x FROM fdi_entreprises GROUP BY nom_normalise HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons users (email)', count(*), NULL
    FROM (SELECT 1 FROM users GROUP BY lower(btrim(email)) HAVING count(*) > 1) d
  UNION ALL SELECT 'doublons lexique (terme)', count(*), left(string_agg(x, ' • '), 300)
    FROM (SELECT min(terme) x FROM lexique GROUP BY lower(btrim(terme)) HAVING count(*) > 1) d
), doubles AS (
  SELECT 'zones : entreprise_ids ≠ zone_entreprises' AS objet, count(*) AS nombre, left(string_agg(z.id, ', '), 300) AS detail
    FROM zones z
   WHERE (SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') FROM unnest(z.entreprise_ids) x)
         IS DISTINCT FROM (SELECT coalesce(array_agg(DISTINCT ze.entreprise_id ORDER BY ze.entreprise_id), '{}') FROM zone_entreprises ze WHERE ze.zone_id = z.id)
  UNION ALL SELECT 'zones avec entreprise_ids rempli (détail : lignes zone_entreprises)',
         (SELECT count(*) FROM zones WHERE cardinality(entreprise_ids) > 0), (SELECT count(*) FROM zone_entreprises)::text
  UNION ALL SELECT 'poles_territoires avec entreprise_ids rempli', count(*), NULL FROM poles_territoires WHERE cardinality(entreprise_ids) > 0
  UNION ALL SELECT 'ref_groupements : pays_ids ≠ ref_pays_groupements', count(*), left(string_agg(g.code, ', '), 300)
    FROM ref_groupements g
   WHERE (SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') FROM unnest(g.pays_ids) x)
         IS DISTINCT FROM (SELECT coalesce(array_agg(DISTINCT pg.pays_id ORDER BY pg.pays_id), '{}') FROM ref_pays_groupements pg WHERE pg.groupement_id = g.id)
  UNION ALL SELECT 'projets : points_focaux_ids ≠ projets_points_focaux', count(*), left(string_agg(p.id::text, ', '), 300)
    FROM projets p
   WHERE (SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') FROM unnest(p.points_focaux_ids) x)
         IS DISTINCT FROM (SELECT coalesce(array_agg(DISTINCT f.id ORDER BY f.id), '{}') FROM projets_points_focaux f WHERE f.projet_id = p.id)
  UNION ALL SELECT 'projets : porteur_projet_id rempli (détail : porteurs_projets sans projet_id)',
         (SELECT count(*) FROM projets WHERE porteur_projet_id IS NOT NULL), (SELECT count(*) FROM porteurs_projets WHERE projet_id IS NULL)::text
  UNION ALL SELECT 'entreprises : pays (texte) ≠ pays du siège (siege_pays_id)', count(*),
         left(string_agg(DISTINCT coalesce(e.pays, '∅') || ' / ' || coalesce(rp.nom_fr, '∅'), ' • '), 300)
    FROM entreprises_installees e LEFT JOIN ref_pays rp ON rp.id = e.siege_pays_id
   WHERE NOT e.is_deleted AND lower(btrim(coalesce(e.pays, ''))) IS DISTINCT FROM lower(btrim(coalesce(rp.nom_fr, '')))
  UNION ALL SELECT 'entreprises_points_focaux : entreprise_id = 0, ou id en double', count(*) FILTER (WHERE entreprise_id = 0) + (count(*) - count(DISTINCT id)), NULL
    FROM entreprises_points_focaux
  UNION ALL SELECT 'accords_traites : ancien fichier unique rempli (détail : lignes accord_fichiers)',
         (SELECT count(*) FROM accords_traites WHERE coalesce(fichier_nom, '') <> '' OR coalesce(fichier_path, '') <> ''), (SELECT count(*) FROM accord_fichiers)::text
)
SELECT rubrique, objet, nombre, detail FROM (
SELECT 'base' AS rubrique, 'statistiques d''activité comptées depuis' AS objet, NULL::bigint AS nombre,
       coalesce((SELECT stats_reset::date::text FROM pg_stat_database WHERE datname = current_database()), 'l''origine')
       || ' · serveur démarré le ' || pg_postmaster_start_time()::date || ' · PostgreSQL ' || current_setting('server_version') AS detail
UNION ALL SELECT 'contrôle', 'index jamais utilisés (hors clés primaires et uniques)', count(*),
       left(string_agg(i.indexrelname || ' (' || pg_size_pretty(pg_relation_size(i.indexrelid)) || ')', ', ' ORDER BY pg_relation_size(i.indexrelid) DESC), 300)
  FROM pg_stat_user_indexes i JOIN pg_index x ON x.indexrelid = i.indexrelid
 WHERE i.schemaname = 'public' AND i.idx_scan = 0 AND NOT x.indisprimary AND NOT x.indisunique
UNION ALL SELECT rubrique, objet, nombre, detail FROM par_table
UNION ALL SELECT rubrique, objet, nombre, detail FROM dyn WHERE nombre > 0
UNION ALL SELECT 'contrôle', objet, nombre, detail FROM doublons WHERE nombre > 0
UNION ALL SELECT 'contrôle', objet, nombre, detail FROM doubles
UNION ALL SELECT 'corbeille', ((xpath('/row/objet/text()', e))[1])::text, ((xpath('/row/lignes/text()', e))[1])::text::bigint,
       concat_ws(' · ', 'déplacée le ' || ((xpath('/row/le/text()', e))[1])::text, 'par ' || ((xpath('/row/migration/text()', e))[1])::text,
                 'RÉTABLIE le ' || ((xpath('/row/retabli/text()', e))[1])::text)
  FROM unnest(xpath('/table/row', query_to_xml(CASE WHEN to_regclass('corbeille.journal') IS NULL
         THEN 'SELECT NULL::text AS objet WHERE false'
         ELSE 'SELECT objet, lignes, deplace_le::date AS le, migration, retabli_le::date AS retabli FROM corbeille.journal ORDER BY id' END,
       false, false, ''))) AS e
) r ORDER BY CASE rubrique WHEN 'base' THEN 0 WHEN 'table' THEN 1 WHEN 'corbeille' THEN 3 ELSE 2 END, objet;
ROLLBACK;
SQL
}

resultat=$(requete | $COMPOSE exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -A -F ' | ' -P footer=off \
  -U "$POSTGRES_USER" -d "$POSTGRES_DB")
printf '%s\n' "$resultat"
echo "✓ Audit terminé : $(printf '%s\n' "$resultat" | wc -l | tr -d ' ') lignes, rien n'a été modifié." >&2
