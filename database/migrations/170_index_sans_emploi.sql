-- =============================================================================
-- 170 — Vingt-neuf index sans emploi, retirés, leur définition gardée
-- =============================================================================
--
-- Étape 9 du nettoyage de la base. Un index ne sert que si une requête peut
-- s'en servir. Sinon, il coûte sans rien rendre : chaque écriture dans sa
-- table le met à jour (saisie, import, purge), et il prend de la place sur le
-- disque comme dans chaque sauvegarde. La 165 en a déjà retiré quatre qui
-- doublaient un index unique.
--
-- COMMENT ILS ONT ÉTÉ CHOISIS. Chaque index ordinaire du schéma public (ni clé
-- primaire, ni unique) a été confronté au code : routes, services, imports,
-- fonctions et déclencheurs de la base. Sur une base d'essai remplie, chaque
-- route GET a été appelée et chaque import rejoué, une première fois
-- normalement, puis avec les parcours séquentiels interdits : Postgres prend
-- alors tout index qui peut servir. Les requêtes que ce relevé n'atteint pas
-- (filtres des écrans, purge, capture) ont été lues dans le code, puis
-- passées à EXPLAIN.
--
-- CE QUI PART.
--
--   A. Douze doublons. Un autre index de la même table commence par les
--      mêmes colonnes, dans le même ordre et sans condition. Il rend tous les
--      services du doublon, recherche comme tri, et il reste en place.
--
--        idx_fdi_alias_normalise            couvert par (alias_normalise, entreprise_id), unique
--        idx_fdi_sig_act_signal,
--        idx_fdi_sig_dest_signal,
--        idx_fdi_sig_nat_signal,
--        idx_fdi_sig_sect_signal            couverts par (signal_id, rang), unique, dans chaque table
--        idx_fdi_sig_lot                    couvert par idx_fdi_sig_lot_ligne (lot_id, ligne)
--        idx_fdi_sous_secteurs_secteur      couvert par (secteur_id, cle_appariement), unique
--        idx_ide_pays                       couvert par (pays, annee, direction, indicateur), unique
--        idx_icm_code, idx_icm_code_annee   couverts par (code, annee, indicateur, direction), unique
--        idx_prospect_contraintes_prospect  couvert par idx_prospect_contraintes_cycle (prospect_id, cycle_num)
--        idx_prospect_echanges_prospect     couvert par idx_prospect_echanges_date (prospect_id, date_echange)
--
--      Les clés étrangères de ces colonnes restent servies par l'index qui
--      couvre.
--
--   B. Dix-sept index qu'aucune requête ne peut employer.
--
--        accords_traites
--          idx_accords_date — les accords se trient par date décroissante,
--            dates absentes à la fin : un index croissant ne rend pas cet
--            ordre, et aucune requête ne filtre sur la date.
--          idx_accords_type — le code filtre sur COALESCE(type_accord, 'tbi'),
--            qu'un index sur la colonne seule ne sert pas.
--        prospects
--          idx_prospects_nom — la recherche par nom est un ILIKE '%…%', qu'un
--            index btree ne sert pas, et aucune liste n'est triée par nom.
--        fdi_projets
--          idx_fdi_projets_ordre_fdi — l'ordre par destination de la 144 a
--            laissé place à l'ordre par date de la 159
--            (idx_fdi_projets_ordre_date).
--          idx_fdi_projets_sans_desc — sa condition (description_en IS NULL)
--            ne couvre pas le filtre de l'écran, qui retient aussi le texte
--            vide.
--          fdi_projets_origine_idx — aucune requête ne filtre sur
--            origine = 'saisie' : la purge d'un lot filtre sur 'import', et
--            les saisies passent en tête par une expression de tri.
--        fdi_signaux_investisseurs
--          idx_fdi_sig_sans_desc — le filtre s'écrit
--            coalesce(description_fr, '') = '', et Postgres ne le rapproche
--            pas de la condition de l'index.
--        fdi_sous_secteurs
--          idx_fdi_sous_secteurs_cle — la clé d'appariement n'est lue qu'en
--            mémoire, à l'import : la base ne la cherche jamais seule.
--        fdi_lignes_supprimees
--          fdi_lignes_supprimees_mois — la capture compare annee * 100 + mois,
--            pas les colonnes. Les autres requêtes passent par les deux index
--            uniques partiels de la table.
--        les sept tables NACE
--          idx_nace_ch_sens_annee, idx_nace_cont_sens_annee,
--          idx_nace_gu_sens_annee, idx_nace_pays_sens_annee,
--          idx_nace_pp_sens_annee, idx_nace_pr_sens_annee,
--          idx_nace_reg_sens_annee, idx_nace_pays_region — l'API lit chaque
--            table en entier, et l'import passe par l'édition et par la clé
--            unique.
--
-- CE QUI RESTE, même rarement employé : tout index qui porte une clé
-- étrangère, puisque la suppression d'une ligne parente le parcourt, et tout
-- index qu'une requête du code peut employer. C'est le cas de la connexion
-- (lower(email)), de la recherche dans le Code des investissements, de la
-- suppression d'un indicateur et des filtres des écrans d'administration.
--
-- RIEN N'EST PERDU. Un index ne contient rien qui ne soit déjà dans sa table :
-- le recréer le reconstruit en entier. Sa définition, avec son commentaire,
-- est gardée au journal de la corbeille, qui accepte pour cela une quatrième
-- nature d'objet, « index ». Pour en remettre un :
--
--     SELECT corbeille.retablir('idx_accords_date');
--
-- LES GARDES, toutes avant le premier changement. Un index n'est retiré que
-- s'il a exactement la définition relue ici et que rien ne s'appuie sur lui
-- (contrainte, ordre physique de la table, identité de réplication). Un
-- doublon n'est retiré que si l'index qui le couvre est en place, valide et
-- commence par les mêmes colonnes. Un index déjà absent est passé. Tout autre
-- écart arrête la migration sans rien modifier.
--
-- LES VERROUS. L'API tourne pendant la migration. Retirer un index verrouille
-- sa table un instant. Les tables sont verrouillées d'un coup et sans
-- attendre, comme à la 165 : si l'une est prise, l'essai rend tout ce qu'il
-- tenait et reprend un dixième de seconde plus tard. Si l'une reste prise une
-- minute, la migration s'arrête sans rien changer.
--
-- La sortie du déploiement est publique. Elle ne montre qu'un avis par index
-- retiré, et aucun nombre tiré des données.
-- =============================================================================

BEGIN;

DO $migration$
DECLARE
    m       CONSTANT text := '170_index_sans_emploi.sql';
    v_liste text;
    v_fin   timestamptz;
    v_prise text;
    v_def   text;
    v_note  text;
    v_ok    boolean;
    r       record;
BEGIN
    -- Les vingt-neuf index : leur table, leur définition relue, l'index qui
    -- couvre un doublon, et la raison gardée au journal.
    CREATE TEMP TABLE index_170 (rang int, tbl text, idx text, definition text,
                                 couvert_par text, raison text) ON COMMIT DROP;
    INSERT INTO index_170 VALUES
        -- A. Les doublons
        ( 1, 'fdi_entreprise_alias', 'idx_fdi_alias_normalise',
             $d$CREATE INDEX idx_fdi_alias_normalise ON public.fdi_entreprise_alias USING btree (alias_normalise)$d$,
             'fdi_entreprise_alias_alias_normalise_entreprise_id_key', NULL),
        ( 2, 'fdi_signal_activites', 'idx_fdi_sig_act_signal',
             $d$CREATE INDEX idx_fdi_sig_act_signal ON public.fdi_signal_activites USING btree (signal_id)$d$,
             'fdi_signal_activites_signal_id_rang_key', NULL),
        ( 3, 'fdi_signal_destinations', 'idx_fdi_sig_dest_signal',
             $d$CREATE INDEX idx_fdi_sig_dest_signal ON public.fdi_signal_destinations USING btree (signal_id)$d$,
             'fdi_signal_destinations_signal_id_rang_key', NULL),
        ( 4, 'fdi_signal_natures', 'idx_fdi_sig_nat_signal',
             $d$CREATE INDEX idx_fdi_sig_nat_signal ON public.fdi_signal_natures USING btree (signal_id)$d$,
             'fdi_signal_natures_signal_id_rang_key', NULL),
        ( 5, 'fdi_signal_secteurs', 'idx_fdi_sig_sect_signal',
             $d$CREATE INDEX idx_fdi_sig_sect_signal ON public.fdi_signal_secteurs USING btree (signal_id)$d$,
             'fdi_signal_secteurs_signal_id_rang_key', NULL),
        ( 6, 'fdi_signaux_investisseurs', 'idx_fdi_sig_lot',
             $d$CREATE INDEX idx_fdi_sig_lot ON public.fdi_signaux_investisseurs USING btree (lot_id)$d$,
             'idx_fdi_sig_lot_ligne', NULL),
        ( 7, 'fdi_sous_secteurs', 'idx_fdi_sous_secteurs_secteur',
             $d$CREATE INDEX idx_fdi_sous_secteurs_secteur ON public.fdi_sous_secteurs USING btree (secteur_id)$d$,
             'fdi_sous_secteurs_secteur_id_cle_appariement_key', NULL),
        ( 8, 'ide_cnuced', 'idx_ide_pays',
             $d$CREATE INDEX idx_ide_pays ON public.ide_cnuced USING btree (pays)$d$,
             'ide_cnuced_pays_annee_direction_indicateur_key', NULL),
        ( 9, 'ide_cnuced_monde', 'idx_icm_code',
             $d$CREATE INDEX idx_icm_code ON public.ide_cnuced_monde USING btree (code)$d$,
             'ide_cnuced_monde_code_annee_indicateur_direction_key', NULL),
        (10, 'ide_cnuced_monde', 'idx_icm_code_annee',
             $d$CREATE INDEX idx_icm_code_annee ON public.ide_cnuced_monde USING btree (code, annee)$d$,
             'ide_cnuced_monde_code_annee_indicateur_direction_key', NULL),
        (11, 'prospect_contraintes', 'idx_prospect_contraintes_prospect',
             $d$CREATE INDEX idx_prospect_contraintes_prospect ON public.prospect_contraintes USING btree (prospect_id)$d$,
             'idx_prospect_contraintes_cycle', NULL),
        (12, 'prospect_echanges', 'idx_prospect_echanges_prospect',
             $d$CREATE INDEX idx_prospect_echanges_prospect ON public.prospect_echanges USING btree (prospect_id)$d$,
             'idx_prospect_echanges_date', NULL),
        -- B. Les index qu'aucune requête ne peut employer
        (13, 'accords_traites', 'idx_accords_date',
             $d$CREATE INDEX idx_accords_date ON public.accords_traites USING btree (date_signature)$d$, NULL,
             $d$Les accords se trient par date décroissante, dates absentes à la fin : un index croissant ne rend pas cet ordre, et aucune requête ne filtre sur la date.$d$),
        (14, 'accords_traites', 'idx_accords_type',
             $d$CREATE INDEX idx_accords_type ON public.accords_traites USING btree (type_accord)$d$, NULL,
             $d$Le code filtre sur COALESCE(type_accord, 'tbi'), qu'un index sur la colonne seule ne sert pas.$d$),
        (15, 'prospects', 'idx_prospects_nom',
             $d$CREATE INDEX idx_prospects_nom ON public.prospects USING btree (nom)$d$, NULL,
             $d$La recherche par nom est un ILIKE '%…%', qu'un index btree ne sert pas, et aucune liste n'est triée par nom.$d$),
        (16, 'fdi_projets', 'idx_fdi_projets_ordre_fdi',
             $d$CREATE INDEX idx_fdi_projets_ordre_fdi ON public.fdi_projets USING btree (lower(regexp_replace(NORMALIZE(COALESCE(pays_dest_brut, ''::text), NFKD), '[^ -~]'::text, ''::text, 'g'::text)), annee DESC, mois DESC NULLS LAST, lot_id, ligne)$d$, NULL,
             $d$L'ordre par destination de la 144 a laissé place à l'ordre par date de la 159 (idx_fdi_projets_ordre_date).$d$),
        (17, 'fdi_projets', 'idx_fdi_projets_sans_desc',
             $d$CREATE INDEX idx_fdi_projets_sans_desc ON public.fdi_projets USING btree (id) WHERE (description_en IS NULL)$d$, NULL,
             $d$Sa condition (description_en IS NULL) ne couvre pas le filtre de l'écran, qui retient aussi le texte vide.$d$),
        (18, 'fdi_projets', 'fdi_projets_origine_idx',
             $d$CREATE INDEX fdi_projets_origine_idx ON public.fdi_projets USING btree (origine) WHERE (origine = 'saisie'::text)$d$, NULL,
             $d$Aucune requête ne filtre sur origine = 'saisie' : la purge d'un lot filtre sur 'import', et les saisies passent en tête par une expression de tri.$d$),
        (19, 'fdi_signaux_investisseurs', 'idx_fdi_sig_sans_desc',
             $d$CREATE INDEX idx_fdi_sig_sans_desc ON public.fdi_signaux_investisseurs USING btree (id) WHERE ((description_fr IS NULL) OR (description_fr = ''::text))$d$, NULL,
             $d$Le filtre s'écrit coalesce(description_fr, '') = '', et Postgres ne le rapproche pas de la condition de l'index.$d$),
        (20, 'fdi_sous_secteurs', 'idx_fdi_sous_secteurs_cle',
             $d$CREATE INDEX idx_fdi_sous_secteurs_cle ON public.fdi_sous_secteurs USING btree (cle_appariement)$d$, NULL,
             $d$La clé d'appariement n'est lue qu'en mémoire, à l'import : la base ne la cherche jamais seule.$d$),
        (21, 'fdi_lignes_supprimees', 'fdi_lignes_supprimees_mois',
             $d$CREATE INDEX fdi_lignes_supprimees_mois ON public.fdi_lignes_supprimees USING btree (base, annee, mois)$d$, NULL,
             $d$La capture compare annee * 100 + mois, pas les colonnes. Les autres requêtes passent par les deux index uniques partiels de la table.$d$),
        (22, 'nace_chapitres', 'idx_nace_ch_sens_annee',
             $d$CREATE INDEX idx_nace_ch_sens_annee ON public.nace_chapitres USING btree (sens, annee)$d$, NULL, NULL),
        (23, 'nace_continents', 'idx_nace_cont_sens_annee',
             $d$CREATE INDEX idx_nace_cont_sens_annee ON public.nace_continents USING btree (sens, annee)$d$, NULL, NULL),
        (24, 'nace_groupe_utilisation', 'idx_nace_gu_sens_annee',
             $d$CREATE INDEX idx_nace_gu_sens_annee ON public.nace_groupe_utilisation USING btree (sens, annee)$d$, NULL, NULL),
        (25, 'nace_pays', 'idx_nace_pays_sens_annee',
             $d$CREATE INDEX idx_nace_pays_sens_annee ON public.nace_pays USING btree (sens, annee)$d$, NULL, NULL),
        (26, 'nace_principaux_produits', 'idx_nace_pp_sens_annee',
             $d$CREATE INDEX idx_nace_pp_sens_annee ON public.nace_principaux_produits USING btree (sens, annee)$d$, NULL, NULL),
        (27, 'nace_produits_regroupes', 'idx_nace_pr_sens_annee',
             $d$CREATE INDEX idx_nace_pr_sens_annee ON public.nace_produits_regroupes USING btree (sens, annee)$d$, NULL, NULL),
        (28, 'nace_regions', 'idx_nace_reg_sens_annee',
             $d$CREATE INDEX idx_nace_reg_sens_annee ON public.nace_regions USING btree (sens, annee)$d$, NULL, NULL),
        (29, 'nace_pays', 'idx_nace_pays_region',
             $d$CREATE INDEX idx_nace_pays_region ON public.nace_pays USING btree (region)$d$, NULL, NULL);

    UPDATE index_170
       SET raison = 'Doublon : ' || couvert_par || ' commence par les mêmes colonnes, dans le même ordre et sans condition, et rend les mêmes services.'
     WHERE couvert_par IS NOT NULL;
    UPDATE index_170
       SET raison = 'L''API lit la table NACE en entier, et l''import passe par l''édition et par la clé unique : aucune requête ne filtre sur ces colonnes.'
     WHERE raison IS NULL;

    -- ── 0. Déjà passée ? Plus aucun des vingt-neuf index ─────────────────────
    IF to_regclass('corbeille.journal') IS NULL OR to_regprocedure('corbeille.retablir(text)') IS NULL THEN
        RAISE EXCEPTION '170 : le journal de la corbeille manque (la 161 doit passer avant). Rien n''est modifié.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM index_170 x WHERE to_regclass('public.' || quote_ident(x.idx)) IS NOT NULL) THEN
        RAISE NOTICE '170 : déjà appliquée, rien à faire';
        RETURN;
    END IF;

    -- ── 1. Les verrous, tous d'un coup et sans attendre ──────────────────────
    --    Les tables dont un index part ; celles des index qui couvrent sont
    --    les mêmes.
    FOR r IN SELECT * FROM index_170 x
              WHERE to_regclass('public.' || quote_ident(x.idx)) IS NOT NULL
              ORDER BY rang LOOP
        IF to_regclass('public.' || quote_ident(r.tbl)) IS NULL THEN
            RAISE EXCEPTION '170 : la table public.% est absente. Rien n''est modifié.', r.tbl;
        END IF;
    END LOOP;
    SELECT string_agg(DISTINCT format('public.%I', x.tbl), ', ')
      INTO v_liste
      FROM index_170 x
     WHERE to_regclass('public.' || quote_ident(x.idx)) IS NOT NULL;
    v_fin := clock_timestamp() + interval '60 seconds';
    LOOP
        BEGIN
            EXECUTE 'LOCK TABLE ' || v_liste || ' IN ACCESS EXCLUSIVE MODE NOWAIT';
            EXIT;
        EXCEPTION WHEN lock_not_available THEN
            -- L'essai est annulé avec tout ce qu'il avait pris.
            v_prise := SQLERRM;
        END;
        IF clock_timestamp() >= v_fin THEN
            RAISE EXCEPTION '170 : % — essayé pendant 60 s : une autre connexion tient la table (une transaction restée ouverte ?). Rien n''est modifié ; relancer une fois la table libre.', v_prise;
        END IF;
        PERFORM pg_sleep(0.1);
    END LOOP;
    -- Verrous pris : plus rien ne devrait attendre. Si un objet imprévu était
    -- pris ailleurs, mieux vaut échouer vite que faire attendre l'API.
    PERFORM set_config('lock_timeout', '5s', true);

    -- ── 2. Les gardes, toutes avant le premier changement ────────────────────
    FOR r IN SELECT * FROM index_170 ORDER BY rang LOOP
        CONTINUE WHEN to_regclass('public.' || quote_ident(r.idx)) IS NULL;

        -- 2a. L'index est celui qui a été relu, sur sa table, et rien ne
        --     s'appuie sur lui.
        SELECT regexp_replace(pg_get_indexdef(i.indexrelid), '\s+', ' ', 'g'),
               i.indrelid = ('public.' || quote_ident(r.tbl))::regclass
               AND NOT i.indisunique AND NOT i.indisprimary AND NOT i.indisexclusion
               AND NOT i.indisclustered AND NOT i.indisreplident
               AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid)
          INTO v_def, v_ok
          FROM pg_index i
         WHERE i.indexrelid = to_regclass('public.' || quote_ident(r.idx));
        IF v_def IS DISTINCT FROM r.definition THEN
            RAISE EXCEPTION '170 : l''index public.% n''a plus la définition relue (index modifié ?). Rien n''est modifié : la lire avec SELECT pg_get_indexdef(''public.%''::regclass), puis adapter cette migration.', r.idx, r.idx;
        END IF;
        IF NOT v_ok THEN
            RAISE EXCEPTION '170 : quelque chose s''appuie sur l''index public.% (une contrainte, l''ordre physique de la table ou l''identité de réplication). Rien n''est modifié.', r.idx;
        END IF;

        -- 2b. Un doublon reste couvert : l'index qui le couvre est en place,
        --     valide, sans condition ni expression, et commence par les mêmes
        --     colonnes, avec les mêmes classes d'opérateurs, collations et
        --     sens de tri.
        CONTINUE WHEN r.couvert_par IS NULL;
        SELECT EXISTS (
            SELECT 1
              FROM pg_index a JOIN pg_class ca ON ca.oid = a.indexrelid
              JOIN pg_index b ON b.indrelid = a.indrelid
                             AND b.indexrelid = to_regclass('public.' || quote_ident(r.couvert_par))
              JOIN pg_class cb ON cb.oid = b.indexrelid
             WHERE a.indexrelid = to_regclass('public.' || quote_ident(r.idx))
               AND cb.relam = ca.relam AND b.indisvalid AND b.indisready AND b.indislive
               AND a.indpred IS NULL AND b.indpred IS NULL AND a.indexprs IS NULL AND b.indexprs IS NULL
               AND (b.indkey::text = a.indkey::text OR b.indkey::text LIKE a.indkey::text || ' %')
               AND (b.indclass::text = a.indclass::text OR b.indclass::text LIKE a.indclass::text || ' %')
               AND (b.indcollation::text = a.indcollation::text OR b.indcollation::text LIKE a.indcollation::text || ' %')
               AND (b.indoption::text = a.indoption::text OR b.indoption::text LIKE a.indoption::text || ' %'))
          INTO v_ok;
        IF NOT v_ok THEN
            RAISE EXCEPTION '170 : l''index public.% ne serait plus couvert par public.% (index absent ou modifié ?). Rien n''est modifié.', r.idx, r.couvert_par;
        END IF;
    END LOOP;

    -- ── 3. Le journal accepte la définition d'un index ───────────────────────
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'corbeille.journal'::regclass AND contype = 'c'
                      AND pg_get_constraintdef(oid) ~ '''index''') THEN
        FOR r IN SELECT conname FROM pg_constraint
                  WHERE conrelid = 'corbeille.journal'::regclass AND contype = 'c'
                    AND pg_get_constraintdef(oid) ~ '\mnature\M'
        LOOP
            EXECUTE format('ALTER TABLE corbeille.journal DROP CONSTRAINT %I', r.conname);
        END LOOP;
        ALTER TABLE corbeille.journal ADD CONSTRAINT journal_nature_check
            CHECK (nature IN ('table', 'colonne', 'fonction', 'index'));
        COMMENT ON COLUMN corbeille.journal.nature IS
            'table, colonne, fonction (l''ancienne version d''une fonction réécrite, dont objet donne le nom et les arguments) ou index (un index retiré, dont objet donne le nom et retablir la définition).';
    END IF;

    -- ── 4. Chaque index : sa définition au journal, puis son retrait ─────────
    FOR r IN SELECT * FROM index_170 ORDER BY rang LOOP
        IF to_regclass('public.' || quote_ident(r.idx)) IS NULL THEN
            RAISE NOTICE '170 : index % absent, rien à retirer', r.idx;
            CONTINUE;
        END IF;
        v_note := obj_description(to_regclass('public.' || quote_ident(r.idx)), 'pg_class');
        INSERT INTO corbeille.journal (objet, nature, lignes, migration, raison, retablir)
        VALUES (r.idx, 'index', 0, m, r.raison,
                pg_get_indexdef(to_regclass('public.' || quote_ident(r.idx))) || ';'
                || CASE WHEN v_note IS NULL THEN ''
                        ELSE format(E'\nCOMMENT ON INDEX public.%I IS %L;', r.idx, v_note) END);
        EXECUTE format('DROP INDEX public.%I RESTRICT', r.idx);
        IF r.couvert_par IS NOT NULL THEN
            RAISE NOTICE '170 : index retiré, % (doublait %)', r.idx, r.couvert_par;
        ELSE
            RAISE NOTICE '170 : index retiré, % (aucune requête ne peut l''employer)', r.idx;
        END IF;
    END LOOP;
    RAISE NOTICE 'corbeille : chaque définition est au journal ; SELECT corbeille.retablir(''<index>'') recrée l''index';
END
$migration$;

COMMIT;
