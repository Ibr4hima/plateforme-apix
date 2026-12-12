-- =============================================================================
-- 161 — La corbeille, et le module BMCE qui y entre le premier
-- =============================================================================
--
-- POURQUOI UNE CORBEILLE. Le nettoyage de la base retire des tables que plus
-- rien n'utilise. Les supprimer tout de suite serait sans retour : une erreur
-- d'analyse ne se rattraperait qu'en restaurant la base entière, en perdant
-- tout ce qui aurait été saisi depuis. Elles sont donc d'abord DÉPLACÉES, avec
-- leurs données, dans un schéma à part, « corbeille » :
--
--   · le site, l'API et les imports ne les voient plus : ils ne travaillent
--     que dans le schéma public ;
--   · les rétablir tient en une commande :
--       SELECT corbeille.retablir('<table>');
--   · elles ne seront supprimées pour de bon qu'après une période sans
--     incident, par une migration explicite.
--
-- corbeille.journal garde, pour chaque objet déplacé : quand, par quelle
-- migration, pourquoi, avec combien de lignes, et le SQL qui le remet en place.
-- Les nombres de lignes restent dans la base : ils ne sont pas affichés ici,
-- car la sortie du déploiement est publique.
--
-- LES GARDES. corbeille.deplacer_tables refuse de déplacer une table, et
-- annule toute la migration, si quelque chose de vivant s'en sert encore :
-- une clé étrangère d'une autre table, une vue, ou une fonction dont le code
-- la nomme. Les liens internes au lot suivent les tables dans la corbeille ;
-- les liens vers des tables vivantes sont retirés (une table de la corbeille
-- ne doit ni bloquer ni modifier une table vivante), et leur recréation est
-- écrite dans le journal.
--
-- LE MODULE BMCE. Le bulletin mensuel du commerce extérieur de l'ANSD,
-- importé en PDF par l'administration. Il est abandonné : depuis le passage
-- aux données NACE, plus aucune page ne montre ces chiffres. Son code (API,
-- extracteur, page d'administration) part dans la même livraison ; rien
-- d'autre ne lisait ses trois tables.
-- =============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS corbeille;
COMMENT ON SCHEMA corbeille IS
    'Tables et colonnes retirées par le nettoyage de la base, gardées avec leurs données le temps de vérifier que rien ne leur manque. Voir corbeille.journal.';

CREATE TABLE IF NOT EXISTS corbeille.journal (
    id          serial PRIMARY KEY,
    objet       text        NOT NULL,   -- « table », ou « table.colonne »
    nature      text        NOT NULL CHECK (nature IN ('table', 'colonne')),
    lignes      bigint      NOT NULL,   -- nombre de lignes au moment du déplacement
    migration   text        NOT NULL,
    raison      text        NOT NULL,
    retablir    text        NOT NULL,   -- SQL qui remet l'objet en place
    deplace_le  timestamptz NOT NULL DEFAULT now(),
    retabli_le  timestamptz             -- renseigné par corbeille.retablir
);
COMMENT ON TABLE corbeille.journal IS
    'Ce que le nettoyage a déplacé dans la corbeille, et comment le rétablir : SELECT corbeille.retablir(objet).';

-- -----------------------------------------------------------------------------
-- Déplacer un lot de tables du schéma public vers la corbeille.
-- Les tables absentes sont signalées et sautées : la fonction peut être
-- rejouée sans effet.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION corbeille.deplacer_tables(p_tables text[], p_migration text, p_raison text)
RETURNS void
LANGUAGE plpgsql
-- Chemin vide de tout schéma applicatif : chaque nom est écrit en entier, et
-- pg_get_constraintdef qualifie les tables visées (public.ref_pays), ce qui
-- rend le SQL de rétablissement exact quel que soit le chemin de qui le lance.
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
    v_lot     oid[];
    v_table   text;
    v_lignes  bigint;
    v_sql     text;
    r         record;
BEGIN
    FOREACH v_table IN ARRAY p_tables LOOP
        IF to_regclass('public.' || quote_ident(v_table)) IS NULL THEN
            RAISE NOTICE 'corbeille : % absente du schéma public, rien à déplacer', v_table;
        END IF;
    END LOOP;

    SELECT array_agg(c.oid) INTO v_lot
      FROM unnest(p_tables) AS u(nom)
      JOIN pg_class c     ON c.relname = u.nom AND c.relkind = 'r'
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public';
    IF v_lot IS NULL THEN
        RETURN;
    END IF;

    -- Garde 1 : une table vivante pointe vers le lot.
    FOR r IN
        SELECT con.conname, src.relname AS source, cible.relname AS cible
          FROM pg_constraint con
          JOIN pg_class src     ON src.oid = con.conrelid
          JOIN pg_namespace sn  ON sn.oid = src.relnamespace
          JOIN pg_class cible   ON cible.oid = con.confrelid
         WHERE con.contype = 'f'
           AND con.confrelid = ANY (v_lot)
           AND NOT con.conrelid = ANY (v_lot)
           AND sn.nspname <> 'corbeille'
    LOOP
        RAISE EXCEPTION 'corbeille : % sert encore à % (clé étrangère %). Rien n''est déplacé.',
            r.cible, r.source, r.conname;
    END LOOP;

    -- Garde 2 : une vue s'appuie sur le lot.
    FOR r IN
        SELECT DISTINCT vue.relname AS vue, t.relname AS cible
          FROM pg_depend d
          JOIN pg_rewrite rw    ON rw.oid = d.objid
          JOIN pg_class vue     ON vue.oid = rw.ev_class
          JOIN pg_namespace vn  ON vn.oid = vue.relnamespace
          JOIN pg_class t       ON t.oid = d.refobjid
         WHERE d.classid = 'pg_rewrite'::regclass
           AND d.refclassid = 'pg_class'::regclass
           AND d.refobjid = ANY (v_lot)
           AND vue.oid <> d.refobjid
           AND vn.nspname <> 'corbeille'
    LOOP
        RAISE EXCEPTION 'corbeille : la vue % lit encore %. Rien n''est déplacé.', r.vue, r.cible;
    END LOOP;

    -- Garde 3 : une fonction nomme une table du lot dans son code (déclencheur
    -- d'une autre table, par exemple). PostgreSQL ne suit pas ces dépendances :
    -- on les cherche dans le texte.
    FOR r IN
        SELECT p.oid::regprocedure::text AS fonction, u.nom AS cible
          FROM pg_proc p
          JOIN pg_namespace pn ON pn.oid = p.pronamespace
          JOIN unnest(p_tables) AS u(nom) ON p.prosrc ~* ('\m' || u.nom || '\M')
         WHERE pn.nspname NOT IN ('pg_catalog', 'information_schema', 'corbeille')
    LOOP
        RAISE EXCEPTION 'corbeille : la fonction % nomme encore %. Rien n''est déplacé.', r.fonction, r.cible;
    END LOOP;

    FOREACH v_table IN ARRAY p_tables LOOP
        CONTINUE WHEN to_regclass('public.' || quote_ident(v_table)) IS NULL;

        EXECUTE format('SELECT count(*) FROM public.%I', v_table) INTO v_lignes;
        v_sql := format('ALTER TABLE corbeille.%I SET SCHEMA public;', v_table);

        -- Liens vers une table vivante, hors du lot : retirés, et notés pour
        -- le rétablissement. Ceux qui restent dans le lot ou la corbeille
        -- suivent la table.
        FOR r IN
            SELECT con.conname, pg_get_constraintdef(con.oid) AS definition
              FROM pg_constraint con
              JOIN pg_class cible  ON cible.oid = con.confrelid
              JOIN pg_namespace cn ON cn.oid = cible.relnamespace
             WHERE con.contype = 'f'
               AND con.conrelid = to_regclass('public.' || quote_ident(v_table))
               AND NOT con.confrelid = ANY (v_lot)
               AND cn.nspname <> 'corbeille'
             ORDER BY con.conname
        LOOP
            v_sql := v_sql || format(E'\nALTER TABLE public.%I ADD CONSTRAINT %I %s;',
                                     v_table, r.conname, r.definition);
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', v_table, r.conname);
        END LOOP;

        EXECUTE format('ALTER TABLE public.%I SET SCHEMA corbeille', v_table);

        INSERT INTO corbeille.journal (objet, nature, lignes, migration, raison, retablir)
        VALUES (v_table, 'table', v_lignes, p_migration, p_raison, v_sql);
        RAISE NOTICE 'corbeille : % déplacée', v_table;
    END LOOP;
END
$fn$;

-- -----------------------------------------------------------------------------
-- Rétablir le dernier déplacement d'un objet : SELECT corbeille.retablir('x');
-- Tout ou rien : si une ligne vise entre-temps un objet disparu (un pays
-- supprimé, par exemple), la recréation du lien échoue et rien ne bouge.
-- Corriger la ligne dans la corbeille, puis relancer.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION corbeille.retablir(p_objet text)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
    j corbeille.journal%ROWTYPE;
BEGIN
    SELECT * INTO j
      FROM corbeille.journal
     WHERE objet = p_objet AND retabli_le IS NULL
     ORDER BY id DESC
     LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'corbeille : aucun déplacement de % à rétablir', p_objet;
    END IF;

    EXECUTE j.retablir;
    UPDATE corbeille.journal SET retabli_le = now() WHERE id = j.id;
    RAISE NOTICE 'corbeille : % rétabli', p_objet;
END
$fn$;

-- -----------------------------------------------------------------------------
-- Le module BMCE
-- -----------------------------------------------------------------------------
SELECT corbeille.deplacer_tables(
    ARRAY['bmce_flux', 'bmce_bulletins', 'bmce_rubriques'],
    '161_corbeille_et_bmce.sql',
    'Module BMCE abandonné : depuis le passage aux données NACE, plus aucune page ne montre ces chiffres.'
);

COMMIT;
