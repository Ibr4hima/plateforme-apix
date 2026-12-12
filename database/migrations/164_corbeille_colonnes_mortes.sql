-- =============================================================================
-- 164 — Trente-quatre colonnes que plus rien n'utilise, vers la corbeille
-- =============================================================================
--
-- Suite du nettoyage de la base (161 à 163), cette fois colonne par colonne.
-- Le code a cessé de les lire et de les écrire dans la publication précédente.
--
-- RIEN N'EST PERDU. Avant de retirer une colonne, ses valeurs sont copiées
-- dans la corbeille, chacune avec la clé de sa ligne :
--
--     corbeille."<table>__<colonne>"   (clé primaire de la table, valeur)
--
-- et le journal garde le SQL qui la remet en place :
--
--     SELECT corbeille.retablir('<table>.<colonne>');
--
-- La colonne revient en fin de table, avec son type, son défaut, son NOT NULL,
-- son commentaire, ses index et ses contraintes. Chaque ligne retrouve sa
-- valeur ; une ligne créée entre-temps reçoit le défaut. Les déclencheurs de
-- la table sont suspendus le temps de remettre les valeurs : un rétablissement
-- ne touche pas aux dates de modification.
--
-- LES GARDES. corbeille.deplacer_colonnes refuse, et annule toute la
-- migration, si une colonne sert encore à autre chose qu'à elle-même : une
-- vue, une clé étrangère qui pointe vers elle, la clé primaire, un index ou
-- une contrainte qui porte aussi sur d'autres colonnes (DROP COLUMN les
-- emporterait sans le dire), un déclencheur, une règle d'accès, une colonne
-- calculée, ou le code d'une fonction — celle d'un déclencheur de la table
-- qui la nomme, ou toute fonction qui nomme la table et la colonne. Un index
-- ou une contrainte sur cette seule colonne part avec elle ; sa recréation est
-- écrite dans le journal.
--
-- LES VERROUS. L'API tourne pendant la migration et lit ces tables. Elles
-- sont verrouillées toutes d'un coup, avec celles que désignent leurs clés
-- étrangères (retirer une clé étrangère touche aussi la table désignée), et
-- sans attendre : si l'une est prise, l'essai rend tout ce qu'il tenait et
-- reprend un dixième de seconde plus tard. La migration ne fait donc pas
-- attendre l'API derrière une table qu'elle attendrait elle-même, et ne peut
-- pas s'interbloquer avec elle. Une fois les verrous pris, le déplacement dure
-- le temps de copier les colonnes. Si une table reste prise une minute (une
-- transaction restée ouverte), la migration s'arrête sans rien changer.
--
-- La sortie du déploiement, publique, ne montre que les avis « déplacée » :
-- les nombres de lignes restent dans la base.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Verrouiller, toutes d'un coup et sans attendre, les tables de colonnes
-- 'table.colonne' du schéma public et les tables que désignent leurs clés
-- étrangères. Rend la main une fois tous les verrous pris ; au bout de
-- p_secondes, s'arrête en erreur.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION corbeille.verrouiller_colonnes(p_colonnes text[], p_secondes int DEFAULT 60)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
    v_tables text;      -- public.a, public.b, … : les noms rendus qualifiés
    v_fin    timestamptz := clock_timestamp() + make_interval(secs => p_secondes);
    v_prise  text;
BEGIN
    SELECT string_agg(t.rel::regclass::text, ', ' ORDER BY t.rel::regclass::text)
      INTO v_tables
      FROM (SELECT c.oid AS rel
              FROM unnest(p_colonnes) AS o(objet)
              JOIN pg_namespace n ON n.nspname = 'public'
              JOIN pg_class c ON c.relnamespace = n.oid AND c.relkind = 'r'
                             AND c.relname = split_part(o.objet, '.', 1)
            UNION
            SELECT con.confrelid
              FROM unnest(p_colonnes) AS o(objet)
              JOIN pg_namespace n ON n.nspname = 'public'
              JOIN pg_class c ON c.relnamespace = n.oid AND c.relkind = 'r'
                             AND c.relname = split_part(o.objet, '.', 1)
              JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = split_part(o.objet, '.', 2)
                                 AND a.attnum > 0 AND NOT a.attisdropped
              JOIN pg_constraint con ON con.conrelid = c.oid AND con.contype = 'f'
                                    AND a.attnum = ANY (con.conkey)) AS t;
    IF v_tables IS NULL THEN
        RETURN;     -- aucune de ces tables : rien à verrouiller
    END IF;

    LOOP
        BEGIN
            EXECUTE 'LOCK TABLE ' || v_tables || ' IN ACCESS EXCLUSIVE MODE NOWAIT';
            RETURN;
        EXCEPTION WHEN lock_not_available THEN
            -- L'essai est annulé avec tout ce qu'il avait pris.
            v_prise := SQLERRM;
        END;
        IF clock_timestamp() >= v_fin THEN
            RAISE EXCEPTION 'corbeille : % — essayé pendant % s : une autre connexion tient la table (une transaction restée ouverte ?). Rien n''est déplacé ; relancer une fois la table libre.',
                v_prise, p_secondes;
        END IF;
        PERFORM pg_sleep(0.1);
    END LOOP;
END
$fn$;

COMMENT ON FUNCTION corbeille.verrouiller_colonnes(text[], int) IS
    'Verrouille d''un coup, sans attendre, les tables de colonnes (''table.colonne'') et celles que désignent leurs clés étrangères ; réessaie pendant p_secondes.';

-- -----------------------------------------------------------------------------
-- Déplacer des colonnes du schéma public vers la corbeille : 'table.colonne'.
-- Les colonnes absentes sont signalées et sautées : la fonction peut être
-- rejouée sans effet.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION corbeille.deplacer_colonnes(p_colonnes text[], p_migration text, p_raison text)
RETURNS void
LANGUAGE plpgsql
-- Le même chemin que deplacer_tables : chaque nom est écrit en entier, et les
-- définitions rendues par le catalogue (types, défauts, index, contraintes)
-- sont qualifiées, donc exactes quel que soit le chemin de qui rétablit.
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
    v_objet    text;
    v_table    text;
    v_colonne  text;
    v_rel      oid;
    v_att      int2;
    v_copie    text;
    v_cle      text;    -- les colonnes de la clé primaire : « id », ou « a, b »
    v_jointure text;    -- t.id = k.id [AND …]
    v_type     text;
    v_nonnul   boolean;
    v_defaut   text;
    v_note     text;
    v_calculee text;
    v_lignes   bigint;
    v_sql      text;
    r          record;
    s          record;
BEGIN
    -- 0. Les tables du lot, verrouillées avant l'examen : rien ne change entre
    --    les gardes et le déplacement. Sans effet si l'appelant les tient déjà.
    PERFORM corbeille.verrouiller_colonnes(p_colonnes);

    -- 1. Tout le lot est examiné avant le moindre changement.
    FOREACH v_objet IN ARRAY p_colonnes LOOP
        IF v_objet !~ '^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$' THEN
            RAISE EXCEPTION 'corbeille : « % » n''est pas de la forme table.colonne. Rien n''est déplacé.', v_objet;
        END IF;
        v_table   := split_part(v_objet, '.', 1);
        v_colonne := split_part(v_objet, '.', 2);

        SELECT c.oid INTO v_rel
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = v_table AND c.relkind = 'r';
        SELECT a.attnum INTO v_att
          FROM pg_attribute a
         WHERE a.attrelid = v_rel AND a.attname = v_colonne AND a.attnum > 0 AND NOT a.attisdropped;
        CONTINUE WHEN v_att IS NULL;    -- absente : signalée à l'étape 2

        IF NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = v_rel AND i.indisprimary) THEN
            RAISE EXCEPTION 'corbeille : % n''a pas de clé primaire, les valeurs de % ne retrouveraient pas leurs lignes. Rien n''est déplacé.',
                v_table, v_objet;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_index i
                    WHERE i.indrelid = v_rel AND i.indisprimary AND v_att = ANY (i.indkey::int2[])) THEN
            RAISE EXCEPTION 'corbeille : % fait partie de la clé primaire. Rien n''est déplacé.', v_objet;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_attribute a
                    WHERE a.attrelid = v_rel AND a.attnum = v_att
                      AND (a.attidentity <> '' OR a.attgenerated <> '')) THEN
            RAISE EXCEPTION 'corbeille : % est une colonne d''identité ou calculée. Rien n''est déplacé.', v_objet;
        END IF;
        v_copie := v_table || '__' || v_colonne;
        IF length(v_copie) > 63 THEN
            RAISE EXCEPTION 'corbeille : le nom corbeille.% serait tronqué. Rien n''est déplacé.', v_copie;
        END IF;
        IF to_regclass(format('corbeille.%I', v_copie)) IS NOT NULL THEN
            RAISE EXCEPTION 'corbeille : corbeille.% existe déjà. Rien n''est déplacé.', v_copie;
        END IF;

        -- Ce qui dépend de la colonne, d'après le catalogue.
        FOR r IN
            SELECT d.classid, d.objid, d.objsubid
              FROM pg_depend d
             WHERE d.refclassid = 'pg_class'::regclass AND d.refobjid = v_rel AND d.refobjsubid = v_att
        LOOP
            IF r.classid = 'pg_attrdef'::regclass THEN
                -- Son propre défaut part avec elle et sera recréé. L'expression
                -- d'une colonne calculée qui la lit est rangée là aussi.
                SELECT a.attname INTO v_calculee
                  FROM pg_attrdef ad
                  JOIN pg_attribute a ON a.attrelid = ad.adrelid AND a.attnum = ad.adnum
                 WHERE ad.oid = r.objid AND ad.adnum <> v_att;
                IF FOUND THEN
                    RAISE EXCEPTION 'corbeille : la colonne calculée %.% lit %. Rien n''est déplacé.',
                        v_table, v_calculee, v_objet;
                END IF;
            ELSIF r.classid = 'pg_constraint'::regclass THEN
                -- Une contrainte de la table sur cette seule colonne part avec
                -- elle et sera recréée ; toute autre la retient.
                SELECT con.conname, con.conrelid::regclass::text AS source,
                       (con.conrelid = v_rel AND con.conkey = ARRAY[v_att]) AS propre
                  INTO s
                  FROM pg_constraint con
                 WHERE con.oid = r.objid;
                IF NOT s.propre THEN
                    RAISE EXCEPTION 'corbeille : la contrainte % de % porte sur %, avec d''autres colonnes ou depuis une autre table. Rien n''est déplacé.',
                        s.conname, s.source, v_objet;
                END IF;
            ELSIF r.classid = 'pg_class'::regclass THEN
                IF r.objid = v_rel THEN
                    -- Une colonne calculée de la table, telle que d'anciennes
                    -- versions de PostgreSQL notent sa dépendance.
                    RAISE EXCEPTION 'corbeille : la colonne calculée %.% lit %. Rien n''est déplacé.',
                        v_table, (SELECT a.attname FROM pg_attribute a WHERE a.attrelid = v_rel AND a.attnum = r.objsubid),
                        v_objet;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_index i
                                WHERE i.indexrelid = r.objid AND i.indrelid = v_rel
                                  AND i.indnatts = 1 AND i.indkey[0] = v_att
                                  AND i.indexprs IS NULL AND i.indpred IS NULL) THEN
                    RAISE EXCEPTION 'corbeille : % dépend de % (index sur plusieurs colonnes ou sur une expression, séquence…). Rien n''est déplacé.',
                        r.objid::regclass, v_objet;
                END IF;
            ELSIF r.classid = 'pg_rewrite'::regclass THEN
                RAISE EXCEPTION 'corbeille : la vue % lit encore %. Rien n''est déplacé.',
                    (SELECT rw.ev_class::regclass::text FROM pg_rewrite rw WHERE rw.oid = r.objid), v_objet;
            ELSE
                RAISE EXCEPTION 'corbeille : % dépend encore de %. Rien n''est déplacé.',
                    pg_describe_object(r.classid, r.objid, r.objsubid), v_objet;
            END IF;
        END LOOP;

        -- Le catalogue ne suit pas le code des fonctions : on y cherche le nom.
        FOR r IN
            SELECT p.oid::regprocedure::text AS fonction
              FROM pg_proc p
              JOIN pg_namespace pn ON pn.oid = p.pronamespace
              JOIN pg_language l   ON l.oid = p.prolang
             WHERE pn.nspname NOT IN ('pg_catalog', 'information_schema', 'corbeille')
               AND l.lanname IN ('plpgsql', 'sql')
               AND p.prosrc ~* ('\m' || v_colonne || '\M')
               AND (p.prosrc ~* ('\m' || v_table || '\M')
                    OR p.oid IN (SELECT t.tgfoid FROM pg_trigger t WHERE t.tgrelid = v_rel AND NOT t.tgisinternal))
        LOOP
            RAISE EXCEPTION 'corbeille : la fonction % nomme encore %. Rien n''est déplacé.', r.fonction, v_objet;
        END LOOP;
    END LOOP;

    -- 2. Les déplacements.
    FOREACH v_objet IN ARRAY p_colonnes LOOP
        v_table   := split_part(v_objet, '.', 1);
        v_colonne := split_part(v_objet, '.', 2);
        v_copie   := v_table || '__' || v_colonne;

        SELECT c.oid INTO v_rel
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = v_table AND c.relkind = 'r';
        SELECT a.attnum INTO v_att
          FROM pg_attribute a
         WHERE a.attrelid = v_rel AND a.attname = v_colonne AND a.attnum > 0 AND NOT a.attisdropped;
        IF v_att IS NULL THEN
            RAISE NOTICE 'corbeille : % absente du schéma public, rien à déplacer', v_objet;
            CONTINUE;
        END IF;

        SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.n),
               string_agg(format('t.%1$I = k.%1$I', a.attname), ' AND ' ORDER BY k.n)
          INTO v_cle, v_jointure
          FROM pg_index i
          CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(att, n)
          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.att
         WHERE i.indrelid = v_rel AND i.indisprimary;

        SELECT format_type(a.atttypid, a.atttypmod)
                 || CASE WHEN a.attcollation <> ty.typcollation
                         THEN (SELECT format(' COLLATE %I.%I', cn.nspname, co.collname)
                                 FROM pg_collation co JOIN pg_namespace cn ON cn.oid = co.collnamespace
                                WHERE co.oid = a.attcollation)
                         ELSE '' END,
               a.attnotnull,
               pg_get_expr(ad.adbin, ad.adrelid),
               col_description(v_rel, v_att)
          INTO v_type, v_nonnul, v_defaut, v_note
          FROM pg_attribute a
          JOIN pg_type ty ON ty.oid = a.atttypid
          LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
         WHERE a.attrelid = v_rel AND a.attnum = v_att;

        -- Les valeurs, avec la clé de leur ligne.
        EXECUTE format('CREATE TABLE corbeille.%I AS SELECT %s, %I FROM public.%I',
                       v_copie, v_cle, v_colonne, v_table);
        EXECUTE format('ALTER TABLE corbeille.%I ADD PRIMARY KEY (%s)', v_copie, v_cle);
        EXECUTE format('COMMENT ON TABLE corbeille.%I IS %L', v_copie,
                       format('Valeurs de la colonne public.%s.%s, mises de côté par %s. Rétablir : SELECT corbeille.retablir(''%s'');',
                              v_table, v_colonne, p_migration, v_objet));
        EXECUTE format('SELECT count(*) FROM corbeille.%I', v_copie) INTO v_lignes;

        -- Le rétablissement : la colonne, son défaut, puis les valeurs. Les
        -- déclencheurs actifs de la table sont suspendus le temps de les
        -- remettre (une date de modification ne doit pas bouger), puis remis
        -- dans leur état.
        v_sql := format('ALTER TABLE public.%I ADD COLUMN %I %s;', v_table, v_colonne, v_type);
        IF v_defaut IS NOT NULL THEN
            v_sql := v_sql || format(E'\nALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT %s;',
                                     v_table, v_colonne, v_defaut);
        END IF;
        v_sql := v_sql || format($r$
DO $retour$
DECLARE
    noms  text[];
    modes text[];
BEGIN
    SELECT array_agg(tgname::text ORDER BY tgname), array_agg(tgenabled::text ORDER BY tgname)
      INTO noms, modes
      FROM pg_catalog.pg_trigger
     WHERE tgrelid = 'public.%1$I'::pg_catalog.regclass AND NOT tgisinternal AND tgenabled <> 'D';
    FOR i IN 1 .. coalesce(cardinality(noms), 0) LOOP
        EXECUTE format('ALTER TABLE public.%1$I DISABLE TRIGGER %%I', noms[i]);
    END LOOP;
    UPDATE public.%1$I AS t SET %2$I = k.%2$I FROM corbeille.%3$I AS k WHERE %4$s;
    %5$s
    FOR i IN 1 .. coalesce(cardinality(noms), 0) LOOP
        EXECUTE format('ALTER TABLE public.%1$I ENABLE %%s TRIGGER %%I',
                       CASE modes[i] WHEN 'A' THEN 'ALWAYS' WHEN 'R' THEN 'REPLICA' ELSE '' END, noms[i]);
    END LOOP;
END
$retour$;$r$,
            v_table, v_colonne, v_copie, v_jointure,
            CASE WHEN v_defaut IS NULL THEN '-- pas de défaut : les lignes nouvelles restent vides'
                 ELSE format('UPDATE public.%I AS t SET %I = DEFAULT WHERE NOT EXISTS (SELECT 1 FROM corbeille.%I AS k WHERE %s);',
                             v_table, v_colonne, v_copie, v_jointure) END);
        IF v_nonnul THEN
            v_sql := v_sql || format(E'\nALTER TABLE public.%I ALTER COLUMN %I SET NOT NULL;', v_table, v_colonne);
        END IF;

        -- Les contraintes et index de la seule colonne partent avec elle.
        FOR r IN
            SELECT con.conname, pg_get_constraintdef(con.oid) AS definition
              FROM pg_constraint con
             WHERE con.conrelid = v_rel AND con.conkey = ARRAY[v_att] AND con.contype <> 'n'
             ORDER BY con.conname
        LOOP
            v_sql := v_sql || format(E'\nALTER TABLE public.%I ADD CONSTRAINT %I %s;', v_table, r.conname, r.definition);
        END LOOP;
        FOR r IN
            SELECT pg_get_indexdef(i.indexrelid) AS definition
              FROM pg_index i
             WHERE i.indrelid = v_rel AND i.indnatts = 1 AND i.indkey[0] = v_att
               AND NOT EXISTS (SELECT 1 FROM pg_constraint con
                                WHERE con.conindid = i.indexrelid AND con.conrelid = v_rel)
             ORDER BY 1
        LOOP
            v_sql := v_sql || E'\n' || r.definition || ';';
        END LOOP;
        IF v_note IS NOT NULL THEN
            v_sql := v_sql || format(E'\nCOMMENT ON COLUMN public.%I.%I IS %L;', v_table, v_colonne, v_note);
        END IF;
        v_sql := v_sql || format(E'\nDROP TABLE corbeille.%I;', v_copie);

        EXECUTE format('ALTER TABLE public.%I DROP COLUMN %I RESTRICT', v_table, v_colonne);

        INSERT INTO corbeille.journal (objet, nature, lignes, migration, raison, retablir)
        VALUES (v_objet, 'colonne', v_lignes, p_migration, p_raison, v_sql);
        RAISE NOTICE 'corbeille : % déplacée', v_objet;
    END LOOP;
END
$fn$;

COMMENT ON FUNCTION corbeille.deplacer_colonnes(text[], text, text) IS
    'Copie les valeurs de colonnes (''table.colonne'') dans la corbeille, puis les retire. Rétablir : SELECT corbeille.retablir(''table.colonne'').';

-- -----------------------------------------------------------------------------
-- Les trente-quatre colonnes, par motif. Un seul bloc : la sortie du
-- déploiement ne montre que les avis « déplacée ».
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    m   CONSTANT text := '164_corbeille_colonnes_mortes.sql';
    lot record;
BEGIN
    CREATE TEMP TABLE lots_164 (rang serial, colonnes text[], raison text) ON COMMIT DROP;
    INSERT INTO lots_164 (colonnes, raison) VALUES
    (ARRAY['accords_traites.fichier_nom', 'accords_traites.fichier_path'],
     'Le document unique d''un accord, d''avant les documents joints un par un (accord_fichiers) : plus aucun code ne le lit ni ne l''écrit.'),
    (ARRAY['accords_traites.created_by', 'entreprises_installees.created_by', 'zone_fichiers.created_by'],
     'L''auteur d''une saisie : aucun écran ne le montrait, et l''API ne l''écrit plus.'),
    (ARRAY['zone_fichiers.taille_ko'],
     'La taille d''un document de zone : jamais calculée par l''API, jamais lue.'),
    (ARRAY['zones.entreprise_ids', 'poles_territoires.entreprise_ids'],
     'Des listes d''entreprises gardées dans chaque zone et chaque pôle : les rattachements, avec leur statut, sont dans zone_entreprises ; aucun écran ne lit ces listes, et l''API ne les écrit plus.'),
    (ARRAY['ref_secteurs.description'],
     'La description d''un secteur NAEMA : aucun écran ne la montre, aucun import ne la remplit.'),
    (ARRAY['ref_devises.code'],
     'Un second code de devise, laissé par une ancienne migration : l''API et les écrans lisent code_iso.'),
    (ARRAY['projets.porteur_projet_id', 'projets.points_focaux_ids'],
     'Les anciens liens d''un projet vers ses porteurs et ses points focaux : les tables porteurs_projets et projets_points_focaux les portent.'),
    (ARRAY['prospects.agent_id', 'prospects.point_entree', 'prospects.adresse'],
     'Des champs d''un ancien formulaire des prospects : aucun écran ne les remplit, l''API ne les lit plus.'),
    (ARRAY['prospect_contraintes.solution_preconisee', 'prospect_contraintes.statut'],
     'La solution et l''état d''une contrainte : aucun écran ne les saisit, et l''état ne pouvait pas changer.'),
    (ARRAY['code_investissement_pdf.version', 'modalites_pdf.version'],
     'Le numéro de version du PDF officiel : aucun écran ne le montre ; seul le titre se modifie.'),
    (ARRAY['bdef_macro_secteurs.ordre', 'bdef_groupes.ordre', 'bdef_secteurs.ordre'],
     'Le rang d''affichage de la nomenclature BDEF : l''API la range par code de l''ANSD.'),
    (ARRAY['fdi_entreprises.pays_id'],
     'Le pays d''une entreprise fDi : les imports ne le renseignent pas ; l''origine se lit sur chaque projet.'),
    (ARRAY['fdi_signaux_investisseurs.champs_verrouilles'],
     'Les verrous de saisie des signaux : aucun écran ne les pose. Ceux des projets restent.'),
    (ARRAY['entreprises_installees.pays'],
     'Le pays d''installation : une entreprise installée l''est au Sénégal, l''API le rend sans le lire. Le pays du siège a sa colonne.'),
    (ARRAY['zones.est_publie'],
     'La publication d''une zone : aucun écran ne la change, l''API ne la lit pas.'),
    (ARRAY['evenement_fichiers.type_fichier', 'pole_fichiers.type_fichier', 'zone_fichiers.type_fichier'],
     'Le format d''un document : le PDF est le seul accepté, et le site le déduit du nom du fichier.'),
    (ARRAY['ide_cnuced.source', 'ide_cnuced_secteurs.source'],
     'La source des données IDE : la CNUCED, valeur par défaut que rien ne lit.'),
    (ARRAY['lexique.ordre'],
     'Le rang d''un terme : aucun écran ne le fixe ; le lexique se range par terme.'),
    (ARRAY['fdi_entreprise_alias.decide_le', 'fdi_entreprise_alias.tronque'],
     'La date d''un arbitrage et la marque de troncature d''un alias : jamais lues ; la troncature se reconnaît au texte.');

    -- Toutes les tables d'un coup, avant le moindre changement (voir « Les
    -- verrous » plus haut).
    PERFORM corbeille.verrouiller_colonnes(ARRAY(SELECT c FROM lots_164, unnest(colonnes) AS c));

    FOR lot IN SELECT l.colonnes, l.raison FROM lots_164 AS l ORDER BY l.rang LOOP
        PERFORM corbeille.deplacer_colonnes(lot.colonnes, m, lot.raison);
    END LOOP;
END
$$;

COMMIT;
