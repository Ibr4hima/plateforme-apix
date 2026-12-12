-- =============================================================================
-- 169 — Les statistiques de la vue Monde des IDE, vers la corbeille
-- =============================================================================
--
-- Suite de l'étape 7C. Pour chaque groupement de pays (continent, région,
-- niveau de revenu, groupe comme la CEDEAO), la table ide_cnuced_monde garde
-- six agrégats des pays membres, par année, indicateur et sens : la somme, la
-- moyenne, le minimum, le maximum, la variance et l'écart type. Le
-- déclencheur trg_sync_icm_on_groupement les reconstruit à chaque changement
-- d'un groupement, donc aussi après chaque import (routes/ide.py,
-- _recalc_monde). La vue Monde ne lit que la somme ; depuis la publication
-- précédente, l'API ne rend plus qu'elle. Une moyenne, un minimum ou un
-- maximum se calculent sur les valeurs de chaque pays membre, que rend
-- GET /ide/monde/details.
--
-- CE QUE FAIT LA MIGRATION, en une seule transaction :
--
--   1. La fonction du déclencheur, public.sync_icm_on_groupement(), est
--      réécrite pour ne calculer que la somme. Le reste ne change pas : la
--      catégorie du groupement, la reconstruction à chaque changement. Son
--      ancienne version est gardée au journal de la corbeille, qui accepte
--      pour cela une troisième nature d'objet, « fonction ».
--   2. Les cinq colonnes moyenne, min, max, variance et ecart_type passent à
--      la corbeille comme à la 164 : leurs valeurs y sont copiées avec la clé
--      de leur ligne, dans corbeille."ide_cnuced_monde__<colonne>" (id, valeur).
--
-- RIEN N'EST PERDU. Pour tout remettre, les cinq colonnes d'abord, puis la
-- fonction :
--
--     SELECT corbeille.retablir('ide_cnuced_monde.moyenne');
--     SELECT corbeille.retablir('ide_cnuced_monde.min');
--     SELECT corbeille.retablir('ide_cnuced_monde.max');
--     SELECT corbeille.retablir('ide_cnuced_monde.variance');
--     SELECT corbeille.retablir('ide_cnuced_monde.ecart_type');
--     SELECT corbeille.retablir('sync_icm_on_groupement()');
--
-- Le dernier appel remet l'ancienne fonction, puis recalcule la vue Monde de
-- tous les groupements : les six agrégats repartent des données IDE du
-- moment. Il refuse tant que les cinq colonnes ne sont pas revenues, car
-- l'ancienne fonction les écrit.
--
-- LES GARDES. La fonction n'est réécrite que si elle est la version relue,
-- celle de la migration 066 reprise par la 116 : son code, aux commentaires
-- et aux espaces près, doit avoir l'empreinte attendue. Si elle a changé et
-- nomme encore l'une des cinq colonnes, la migration s'arrête sans rien
-- modifier. Si elle ne les nomme plus, elle est laissée telle quelle. Les
-- gardes de la 164 s'ajoutent : une vue, un index ou une contrainte sur
-- plusieurs colonnes, ou une autre fonction qui nommerait les colonnes arrête
-- tout.
--
-- LES VERROUS. ide_cnuced_monde et ref_groupements sont verrouillées d'un
-- coup et sans attendre, comme à la 164. Verrouiller aussi ref_groupements
-- fait attendre la fin de la migration à tout changement d'un groupement,
-- direct ou venu de ref_pays_groupements et de ref_pays par leurs
-- déclencheurs. Sans ce verrou, un changement commencé avec l'ancienne
-- fonction échouerait au moment d'écrire les colonnes disparues. Les lectures
-- des deux tables attendent le temps de la copie. Si l'une reste prise une
-- minute, la migration s'arrête sans rien changer.
--
-- La sortie du déploiement est publique. Elle ne montre que les avis
-- « réécrite » et « déplacée », et aucun nombre tiré des données.
-- =============================================================================

BEGIN;

DO $migration$
DECLARE
    m          CONSTANT text   := '169_corbeille_statistiques_monde.sql';
    v_colonnes CONSTANT text[] := ARRAY['ide_cnuced_monde.moyenne', 'ide_cnuced_monde.min',
                                        'ide_cnuced_monde.max', 'ide_cnuced_monde.variance',
                                        'ide_cnuced_monde.ecart_type'];
    -- L'empreinte du code relu (066, repris par la 116), aux commentaires et
    -- aux espaces près.
    v_attendue CONSTANT text   := '9d36134e49b0f3b3375d62887b9bc67b';
    v_fonction regprocedure;
    v_code     text;
    v_note     text;
    v_reecrite boolean := false;
    r          record;
BEGIN
    -- ── 0. Déjà passée ? Plus aucune des cinq colonnes ───────────────────────
    IF to_regclass('public.ide_cnuced_monde') IS NULL THEN
        RAISE EXCEPTION '169 : la table public.ide_cnuced_monde est absente. Rien n''est modifié.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = 'public.ide_cnuced_monde'::regclass
                      AND attname IN ('moyenne', 'min', 'max', 'variance', 'ecart_type')
                      AND attnum > 0 AND NOT attisdropped) THEN
        RAISE NOTICE '169 : déjà appliquée, rien à faire';
        RETURN;
    END IF;
    IF to_regprocedure('corbeille.deplacer_colonnes(text[], text, text)') IS NULL
       OR to_regprocedure('corbeille.verrouiller_colonnes(text[], integer)') IS NULL THEN
        RAISE EXCEPTION '169 : les fonctions de la corbeille manquent (la 164 doit passer avant). Rien n''est modifié.';
    END IF;
    v_fonction := to_regprocedure('public.sync_icm_on_groupement()');
    IF v_fonction IS NULL OR to_regclass('public.ref_groupements') IS NULL THEN
        RAISE EXCEPTION '169 : la fonction public.sync_icm_on_groupement() ou la table public.ref_groupements est absente. Rien n''est modifié.';
    END IF;

    -- ── 1. Les deux tables, verrouillées d'un coup et sans attendre ──────────
    --    ('ref_groupements.code' ne sert qu'à désigner la table.)
    PERFORM corbeille.verrouiller_colonnes(v_colonnes || 'ref_groupements.code'::text);

    -- ── 2. La fonction : la somme seule ──────────────────────────────────────
    SELECT p.prosrc, obj_description(p.oid, 'pg_proc') INTO v_code, v_note
      FROM pg_proc p
     WHERE p.oid = v_fonction;

    IF md5(btrim(regexp_replace(regexp_replace(v_code, '--[^\n]*', '', 'g'), '\s+', ' ', 'g'))) = v_attendue THEN
        -- Le journal accepte l'ancienne version d'une fonction.
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
                        WHERE conrelid = 'corbeille.journal'::regclass AND contype = 'c'
                          AND pg_get_constraintdef(oid) ~ '''fonction''') THEN
            FOR r IN SELECT conname FROM pg_constraint
                      WHERE conrelid = 'corbeille.journal'::regclass AND contype = 'c'
                        AND pg_get_constraintdef(oid) ~ '\mnature\M'
            LOOP
                EXECUTE format('ALTER TABLE corbeille.journal DROP CONSTRAINT %I', r.conname);
            END LOOP;
            ALTER TABLE corbeille.journal ADD CONSTRAINT journal_nature_check
                CHECK (nature IN ('table', 'colonne', 'fonction'));
            COMMENT ON COLUMN corbeille.journal.nature IS
                'table, colonne, ou fonction : l''ancienne version d''une fonction réécrite, dont objet donne le nom et les arguments.';
        END IF;

        -- Le rétablissement : vérifier que les cinq colonnes sont revenues,
        -- remettre l'ancienne fonction et son commentaire, puis recalculer la
        -- vue Monde. corbeille.retablir tourne avec le seul schéma pg_catalog
        -- dans son chemin ; la fonction, qui nomme ses tables sans schéma, a
        -- besoin de public pour le recalcul.
        INSERT INTO corbeille.journal (objet, nature, lignes, migration, raison, retablir)
        VALUES ('sync_icm_on_groupement()', 'fonction', 0, m,
                'L''ancienne fonction du déclencheur trg_sync_icm_on_groupement : elle calculait aussi la moyenne, le minimum, '
                'le maximum, la variance et l''écart type des pays membres. La plateforme ne lit que la somme depuis l''étape 7C.',
                format($r$DO $retour$
BEGIN
    IF (SELECT count(*) FROM pg_catalog.pg_attribute
         WHERE attrelid = 'public.ide_cnuced_monde'::pg_catalog.regclass
           AND attname IN ('moyenne', 'min', 'max', 'variance', 'ecart_type')
           AND attnum > 0 AND NOT attisdropped) < 5 THEN
        RAISE EXCEPTION 'corbeille : l''ancienne fonction écrit les cinq colonnes moyenne, min, max, variance et ecart_type de ide_cnuced_monde. Les rétablir d''abord, une par une : SELECT corbeille.retablir(''ide_cnuced_monde.moyenne''), et ainsi de suite. Rien n''est rétabli.';
    END IF;
END
$retour$;
%s;
COMMENT ON FUNCTION public.sync_icm_on_groupement() IS %s;
SET LOCAL search_path = public, pg_catalog;
UPDATE public.ref_groupements SET code = code;$r$,
                       pg_get_functiondef(v_fonction), coalesce(quote_literal(v_note), 'NULL')));

        CREATE OR REPLACE FUNCTION public.sync_icm_on_groupement() RETURNS trigger
            LANGUAGE plpgsql
            AS $fn$
DECLARE
    v_categorie VARCHAR(100);
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM ide_cnuced_monde WHERE code = OLD.code;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        DELETE FROM ide_cnuced_monde WHERE code = OLD.code;
    END IF;

    IF array_length(NEW.pays_ids, 1) > 0 THEN
        -- Déterminer la catégorie via nom_fr ↔ ref_pays
        IF NEW.nom_fr IN (SELECT DISTINCT continent FROM ref_pays WHERE continent IS NOT NULL) THEN
            v_categorie := 'continent';
        ELSIF NEW.nom_fr IN (SELECT DISTINCT niveau_revenu FROM ref_pays WHERE niveau_revenu IS NOT NULL) THEN
            v_categorie := 'revenu';
        ELSIF NEW.nom_fr IN (SELECT DISTINCT region_geo FROM ref_pays WHERE region_geo IS NOT NULL) THEN
            SELECT DISTINCT p.continent INTO v_categorie
            FROM ref_pays p
            WHERE p.region_geo = NEW.nom_fr AND p.continent IS NOT NULL
            LIMIT 1;
        ELSE
            v_categorie := 'groupe';
        END IF;

        -- La somme des pays membres, seul agrégat que lit la plateforme.
        INSERT INTO ide_cnuced_monde
            (code, nom_fr, categorie, annee, indicateur, direction, somme)
        SELECT
            NEW.code, NEW.nom_fr, v_categorie,
            c.annee, c.indicateur, c.direction,
            SUM(c.valeur)
        FROM ide_cnuced c
        WHERE c.ref_pays_id = ANY(NEW.pays_ids)
          AND c.valeur IS NOT NULL
        GROUP BY c.annee, c.indicateur, c.direction
        ORDER BY c.annee, c.indicateur, c.direction;
    END IF;

    RETURN NEW;
END;
$fn$;
        COMMENT ON FUNCTION public.sync_icm_on_groupement() IS
            'Déclencheur de ref_groupements : reconstruit dans ide_cnuced_monde, pour le groupement changé, la somme des pays membres par année, indicateur et sens, avec la catégorie du groupement.';
        v_reecrite := true;
    ELSIF v_code ~* '\m(moyenne|min|max|variance|ecart_type)\M' THEN
        RAISE EXCEPTION '169 : la fonction public.sync_icm_on_groupement() n''est pas la version relue, et elle écrit encore les colonnes à retirer. Rien n''est modifié : la lire avec SELECT pg_get_functiondef(''public.sync_icm_on_groupement()''::regprocedure), puis adapter cette migration.';
    END IF;
    -- Sinon, la fonction ne nomme plus les colonnes : elle reste telle quelle.

    -- ── 3. Les cinq colonnes, avec les gardes de la 164 ──────────────────────
    PERFORM corbeille.deplacer_colonnes(v_colonnes, m,
        'Cinq agrégats de la vue Monde des IDE (moyenne, minimum, maximum, variance et écart type des pays membres) : '
        'la plateforme ne lit que la somme depuis l''étape 7C. GET /ide/monde/details rend la valeur de chaque pays.');

    -- L'avis vient après le déplacement : si une garde arrête tout, la sortie
    -- ne montre pas une réécriture que la transaction annule.
    IF v_reecrite THEN
        RAISE NOTICE 'corbeille : sync_icm_on_groupement() réécrite, l''ancienne version est au journal';
    END IF;
END
$migration$;

COMMIT;
