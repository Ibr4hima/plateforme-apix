-- =============================================================================
-- 167 — La colonne is_deleted de huit tables, vers la corbeille
-- =============================================================================
--
-- Suite de la 166. Huit tables portaient une colonne is_deleted : accords_traites,
-- avantages_incitations, entreprises_installees, evenements, potentialites,
-- projets, prospects et zones. C'était un drapeau d'effacement logique que rien
-- ne mettait jamais à vrai, puisque supprimer une fiche efface la ligne. Depuis
-- la publication précédente, la plateforme ne le lit plus, et les deux index
-- des prospects qui en dépendaient ont été refaits sans lui (166).
--
-- RIEN N'EST PERDU. Comme pour la 164, les valeurs de la colonne sont copiées
-- dans la corbeille avant son retrait, chacune avec la clé de sa ligne :
--
--     corbeille."<table>__is_deleted"   (id, is_deleted)
--
-- et le journal garde le SQL qui la remet en place, avec son type, son défaut
-- (false) et son NOT NULL :
--
--     SELECT corbeille.retablir('<table>.is_deleted');
--
-- LES GARDES. La 166 a vérifié que la colonne valait false partout, et plus
-- rien ne l'écrit depuis. Si une ligne la porte malgré tout à vrai ou à vide,
-- la migration s'arrête sans rien modifier et nomme les tables concernées.
-- Les gardes de la 164 s'ajoutent à celle-ci : une vue, un index sur
-- plusieurs colonnes ou une fonction qui nommerait encore la colonne arrête
-- tout.
--
-- LES VERROUS. Ceux de la 164 : les huit tables sont verrouillées d'un coup et
-- sans attendre. Si l'une est prise, l'essai reprend un dixième de seconde
-- plus tard, pendant une minute au plus.
--
-- La sortie du déploiement est publique. Elle ne montre que des avis
-- « déplacée », et aucun nombre tiré des données.
-- =============================================================================

BEGIN;

DO $migration$
DECLARE
    m          CONSTANT text   := '167_corbeille_is_deleted.sql';
    v_tables   CONSTANT text[] := ARRAY[
        'accords_traites', 'avantages_incitations', 'entreprises_installees', 'evenements',
        'potentialites', 'projets', 'prospects', 'zones'];
    v_colonnes text[];
    v_presentes text[] := '{}';
    v_cachees  text[] := '{}';
    v_tbl      text;
    v_ok       boolean;
BEGIN
    -- ── 0. Déjà passée ? Plus aucune des huit colonnes ───────────────────────
    FOREACH v_tbl IN ARRAY v_tables LOOP
        IF to_regclass('public.' || v_tbl) IS NULL THEN
            RAISE EXCEPTION '167 : la table public.% est absente. Rien n''est modifié.', v_tbl;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = ('public.' || v_tbl)::regclass AND attname = 'is_deleted'
                      AND attnum > 0 AND NOT attisdropped) THEN
            v_presentes := v_presentes || v_tbl;
        END IF;
    END LOOP;
    IF cardinality(v_presentes) = 0 THEN
        RAISE NOTICE '167 : déjà appliquée, rien à faire';
        RETURN;
    END IF;
    IF to_regprocedure('corbeille.deplacer_colonnes(text[], text, text)') IS NULL
       OR to_regprocedure('corbeille.verrouiller_colonnes(text[], integer)') IS NULL THEN
        RAISE EXCEPTION '167 : les fonctions de la corbeille manquent (la 164 doit passer avant). Rien n''est modifié.';
    END IF;
    v_colonnes := ARRAY(SELECT t || '.is_deleted' FROM unnest(v_presentes) AS t);

    -- ── 1. Les tables, verrouillées d'un coup et sans attendre ───────────────
    PERFORM corbeille.verrouiller_colonnes(v_colonnes);

    -- ── 2. La garde : la colonne vaut false partout ──────────────────────────
    FOREACH v_tbl IN ARRAY v_presentes LOOP
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE is_deleted IS NOT FALSE)', v_tbl) INTO v_ok;
        IF v_ok THEN
            v_cachees := v_cachees || v_tbl;
        END IF;
    END LOOP;
    IF cardinality(v_cachees) > 0 THEN
        RAISE EXCEPTION '167 : des lignes ont is_deleted vrai ou vide dans : %. Depuis la 166, plus rien ne devrait écrire la colonne. Rien n''est modifié : examiner ces lignes, puis relancer.',
            array_to_string(v_cachees, ', ');
    END IF;

    -- ── 3. Le déplacement, avec les gardes de la 164 ─────────────────────────
    PERFORM corbeille.deplacer_colonnes(v_colonnes, m,
        'Le drapeau d''effacement logique : rien ne le mettait à vrai (supprimer une fiche efface la ligne), '
        'il valait false partout, et la plateforme ne le lit plus depuis la 166.');
END
$migration$;

COMMIT;
