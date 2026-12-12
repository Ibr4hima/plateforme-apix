-- =============================================================================
-- 166 — is_deleted : la plateforme cesse de lire la colonne
-- =============================================================================
--
-- Huit tables portent une colonne is_deleted : accords_traites,
-- avantages_incitations, entreprises_installees, evenements, potentialites,
-- projets, prospects et zones. Rien ne la met jamais à vrai : supprimer une
-- fiche efface la ligne. Le code publié avec cette migration cesse de la
-- lire. La colonne elle-même partira à la corbeille avec la migration
-- suivante, une fois ce code en ligne : l'ancien code tourne encore pendant
-- la migration, et la lit.
--
-- Cette migration fait deux choses :
--
--  1. LA GARDE. Une ligne dont is_deleted est vrai ou vide est aujourd'hui
--     cachée partout ; le nouveau code l'afficherait. S'il en existe une, la
--     migration s'arrête sans rien modifier, et le message nomme les tables
--     concernées. Le déploiement s'arrête avec elle : l'ancien code reste en
--     ligne. Il faut alors examiner ces lignes (les supprimer, ou remettre
--     is_deleted à false), puis relancer.
--
--  2. Les deux index des prospects posés par la 155 (les cartes, les onglets)
--     ne couvraient que les lignes où is_deleted = false. Le nouveau code ne
--     pose plus cette condition, et ne pourrait donc plus s'en servir. Les
--     deux index sont refaits sur toutes les lignes, sous le même nom et avec
--     les mêmes colonnes. L'ancien code s'en sert aussi : un index sans
--     condition convient aux deux.
--
-- LES VERROUS. Comme pour la 164 et la 165, l'API tourne pendant la
-- migration. La table des prospects est verrouillée sans attendre. Si elle
-- est prise, l'essai reprend un dixième de seconde plus tard, pendant une
-- minute au plus. Refaire les deux index ne prend qu'un instant.
--
-- La sortie du déploiement est publique. Elle ne montre que des avis
-- « 166 : … » qui décrivent la structure, et aucun nombre tiré des données.
-- =============================================================================

BEGIN;

DO $migration$
DECLARE
    v_tables constant text[] := ARRAY[
        'accords_traites', 'avantages_incitations', 'entreprises_installees', 'evenements',
        'potentialites', 'projets', 'prospects', 'zones'];
    v_condition constant text := '(is_deleted = false)';
    v_cachees   text[] := '{}';
    v_tbl       text;
    v_ok        boolean;
    v_fin       timestamptz;
    v_prise     text;
    v_pred      text;
    r           record;
BEGIN
    -- Les deux index, tels que la 155 les a posés, sans leur condition
    CREATE TEMP TABLE index_166 (rang int, idx text, definition text) ON COMMIT DROP;
    INSERT INTO index_166 VALUES
        (1, 'idx_prospects_cartes',
            'CREATE INDEX idx_prospects_cartes ON public.prospects (created_at DESC NULLS LAST, id DESC)'),
        (2, 'idx_prospects_onglets',
            'CREATE INDEX idx_prospects_onglets ON public.prospects (issue, a_des_echanges) '
            'INCLUDE (debut_cycle, dernier_echange_cycle, siege_id, secteur_ids)');

    -- ── 0. Déjà passée ? Les deux index existent, sans condition ─────────────
    IF NOT EXISTS (
        SELECT 1 FROM index_166 x
         WHERE NOT EXISTS (SELECT 1 FROM pg_index i
                            WHERE i.indexrelid = to_regclass('public.' || x.idx)
                              AND i.indrelid = 'public.prospects'::regclass
                              AND i.indpred IS NULL)) THEN
        RAISE NOTICE '166 : déjà appliquée, rien à faire';
        RETURN;
    END IF;

    -- ── 1. Le verrou des prospects, sans attendre ────────────────────────────
    FOREACH v_tbl IN ARRAY v_tables LOOP
        IF to_regclass('public.' || v_tbl) IS NULL THEN
            RAISE EXCEPTION '166 : la table public.% est absente. Rien n''est modifié.', v_tbl;
        END IF;
    END LOOP;
    v_fin := clock_timestamp() + interval '60 seconds';
    LOOP
        BEGIN
            LOCK TABLE public.prospects IN ACCESS EXCLUSIVE MODE NOWAIT;
            EXIT;
        EXCEPTION WHEN lock_not_available THEN
            v_prise := SQLERRM;
        END;
        IF clock_timestamp() >= v_fin THEN
            RAISE EXCEPTION '166 : % — essayé pendant 60 s : une autre connexion tient la table (une transaction restée ouverte ?). Rien n''est modifié ; relancer une fois la table libre.', v_prise;
        END IF;
        PERFORM pg_sleep(0.1);
    END LOOP;
    PERFORM set_config('lock_timeout', '5s', true);

    -- ── 2. Les gardes, toutes avant le premier changement ────────────────────

    -- 2a. Les huit colonnes sont là, et aucune ligne n'est cachée
    FOREACH v_tbl IN ARRAY v_tables LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_attribute
                        WHERE attrelid = ('public.' || v_tbl)::regclass AND attname = 'is_deleted'
                          AND NOT attisdropped) THEN
            RAISE EXCEPTION '166 : la colonne %.is_deleted est absente : la base est dans un état inattendu. Rien n''est modifié.', v_tbl;
        END IF;
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE is_deleted IS NOT FALSE)', v_tbl) INTO v_ok;
        IF v_ok THEN
            v_cachees := v_cachees || v_tbl;
        END IF;
    END LOOP;
    IF cardinality(v_cachees) > 0 THEN
        RAISE EXCEPTION '166 : des lignes ont is_deleted vrai ou vide dans : %. Elles sont cachées aujourd''hui, et le nouveau code les afficherait. Rien n''est modifié : examiner ces lignes (les supprimer, ou remettre is_deleted à false), puis relancer.',
            array_to_string(v_cachees, ', ');
    END IF;

    -- 2b. Chaque index est absent, sans condition, ou avec celle de la 155
    FOR r IN SELECT * FROM index_166 ORDER BY rang LOOP
        CONTINUE WHEN to_regclass('public.' || r.idx) IS NULL;
        SELECT pg_get_expr(i.indpred, i.indrelid) INTO v_pred
          FROM pg_index i
         WHERE i.indexrelid = to_regclass('public.' || r.idx) AND i.indrelid = 'public.prospects'::regclass;
        IF NOT FOUND OR (v_pred IS NOT NULL AND v_pred <> v_condition) THEN
            RAISE EXCEPTION '166 : l''index public.% n''est pas celui que la 155 a posé sur les prospects. Rien n''est modifié.', r.idx;
        END IF;
    END LOOP;

    -- ── 3. Les deux index, refaits sur toutes les lignes ─────────────────────
    FOR r IN SELECT * FROM index_166 ORDER BY rang LOOP
        IF to_regclass('public.' || r.idx) IS NULL THEN
            EXECUTE r.definition;
            RAISE NOTICE '166 : index % posé sur toutes les lignes (il manquait)', r.idx;
        ELSIF EXISTS (SELECT 1 FROM pg_index i
                       WHERE i.indexrelid = to_regclass('public.' || r.idx) AND i.indpred IS NOT NULL) THEN
            EXECUTE format('DROP INDEX public.%I', r.idx);
            EXECUTE r.definition;
            RAISE NOTICE '166 : index % refait sur toutes les lignes (sans la condition is_deleted = false)', r.idx;
        END IF;
    END LOOP;
END
$migration$;

COMMIT;
