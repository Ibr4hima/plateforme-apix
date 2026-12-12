-- =============================================================================
-- 165 — La structure de la base, corrigée sans perte de données
-- =============================================================================
--
-- Suite du nettoyage de la base (161 à 164). Aucune ligne n'est ajoutée,
-- modifiée ni supprimée : seule la structure change.
--
--  1. entreprises_points_focaux reçoit sa clé primaire (id) : c'était la seule
--     table sans. Son entreprise_id perd le défaut 0, qui ne désigne aucune
--     entreprise ; toute insertion fournit déjà l'entreprise.
--
--  2. Sept liens que rien ne garantissait deviennent des clés étrangères :
--       zones → région, département, arrondissement ;
--       avantages et incitations → secteur, branche, activité ;
--       projets → zone.
--     Comme pour les entreprises et les projets, la base refuse de supprimer
--     une région ou une activité encore citée ; l'API le dit en clair (409).
--     La zone d'un projet, elle, est vidée si la zone est supprimée, comme le
--     rattachement d'une entreprise disparaît avec la zone.
--
--  3. Les déclencheurs qui remettaient à 1 le compteur d'identifiants d'une
--     table vidée partent, avec leurs deux fonctions : un ancien numéro
--     pouvait être réattribué alors que des listes le citaient encore.
--
--  4. porteurs_projets : le compteur qui sert vraiment lui est rattaché, au
--     type de la colonne ; l'ancien (projet_moa_id_seq), inutilisé, part ; les
--     contraintes perdent le nom de l'ancienne table projet_moa.
--
--  5. Quatre fonctions mortes (trois pour les anciennes tables zones_zes,
--     zones_zai et zones_zfi, une copie de set_updated_at) et quatre index qui
--     doublaient un index unique.
--
--  6. users.role prend « agent » pour défaut : « restreint » n'existe plus.
--
--  7. updated_at : toute table qui en a un le tient à jour par le même
--     déclencheur, set_updated_at(). Seize tables n'en avaient pas, dont les
--     huit du Code et des Modalités, où la date ne bougeait jamais ; celui des
--     projets passait par une seconde copie de la fonction, qui part aussi.
--
-- LES GARDES. Tout est vérifié avant le premier changement : un point focal
-- qui partage son identifiant, un lien qui cite un élément disparu, une
-- fonction à retirer encore citée ailleurs, un index qui ne serait plus
-- couvert, un compteur inattendu. Au moindre écart, la migration s'arrête,
-- rien n'est modifié, et le message dit quoi corriger.
--
-- LES VERROUS. Comme pour la 164 : l'API tourne pendant la migration. Toutes
-- les tables touchées sont verrouillées d'un coup et sans attendre ; si l'une
-- est prise, l'essai rend tout et reprend un dixième de seconde plus tard.
-- Pas de file d'attente derrière l'API, pas d'interblocage avec elle. Si une
-- table reste prise une minute (une transaction restée ouverte), la migration
-- s'arrête sans rien changer.
--
-- La sortie du déploiement, publique, ne montre que des avis « 165 : … » qui
-- décrivent la structure : aucun nombre tiré des données.
-- =============================================================================

BEGIN;

DO $migration$
DECLARE
    -- Les huit contraintes que pose la 165 : toutes présentes, elle est déjà passée
    v_contraintes constant text[] := ARRAY[
        'entreprises_points_focaux_pkey',
        'zones_region_id_fkey', 'zones_departement_id_fkey', 'zones_arrondissement_id_fkey',
        'avantages_incitations_secteur_id_fkey', 'avantages_incitations_branche_id_fkey',
        'avantages_incitations_activite_id_fkey', 'projets_zone_investissement_fkey'];
    -- Tables dont updated_at n'avait pas de déclencheur
    v_tables_maj constant text[] := ARRAY[
        'avantages_incitations', 'code_articles', 'code_chapitres', 'code_investissement_pdf', 'code_sections',
        'lexique', 'modalites_articles', 'modalites_chapitres', 'modalites_pdf', 'modalites_sections',
        'potentialites', 'projets_points_focaux', 'prospect_contraintes', 'prospects', 'users', 'zones'];
    -- Fonctions sans usage, et celles des déclencheurs qui partent
    v_mortes   constant text[] := ARRAY['generate_zone_id', 'generate_zone_id_dynamic', 'sync_entreprise_zone', 'update_updated_at'];
    v_remise   constant text[] := ARRAY['auto_reset_seq', 'reset_seq_if_empty'];
    v_copie    constant text   := 'update_projets_updated_at';
    v_fonctions_remise oid[];
    v_n        int;
    v_liste    text;
    v_fin      timestamptz;
    v_prise    text;
    v_ok       boolean;
    v_oid      oid;
    v_nom      text;
    v_qui      text;
    v_max      bigint;
    v_dernier  bigint;
    v_noms     text[] := '{}';
    r          record;
BEGIN
    -- ── 0. Déjà passée ? ─────────────────────────────────────────────────────
    SELECT count(*) INTO v_n
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
     WHERE c.relnamespace = 'public'::regnamespace AND k.conname = ANY (v_contraintes);
    IF v_n = cardinality(v_contraintes) THEN
        RAISE NOTICE '165 : déjà appliquée, rien à faire';
        RETURN;
    ELSIF v_n > 0 THEN
        RAISE EXCEPTION '165 : la base est dans un état inattendu (une partie des contraintes de la 165 existe déjà). Rien n''est modifié.';
    END IF;

    -- Les sept liens : table, colonne, table désignée, action à la suppression, ce que dit l'erreur
    CREATE TEMP TABLE liens_165 (rang int, tbl text, col text, cible text, suppression text, libelle text) ON COMMIT DROP;
    INSERT INTO liens_165 VALUES
        (1, 'zones', 'region_id',          'ref_regions',         'NO ACTION', 'des zones citent une région'),
        (2, 'zones', 'departement_id',     'ref_departements',    'NO ACTION', 'des zones citent un département'),
        (3, 'zones', 'arrondissement_id',  'ref_arrondissements', 'NO ACTION', 'des zones citent un arrondissement'),
        (4, 'avantages_incitations', 'secteur_id',  'ref_secteurs',  'NO ACTION', 'des avantages et incitations citent un secteur'),
        (5, 'avantages_incitations', 'branche_id',  'ref_branches',  'NO ACTION', 'des avantages et incitations citent une branche'),
        (6, 'avantages_incitations', 'activite_id', 'ref_activites', 'NO ACTION', 'des avantages et incitations citent une activité'),
        (7, 'projets', 'zone_investissement', 'zones', 'SET NULL', 'des projets citent une zone');

    -- Les quatre index en double : l'index retiré, celui qui le couvre
    CREATE TEMP TABLE index_165 (rang int, tbl text, idx text, couvert_par text) ON COMMIT DROP;
    INSERT INTO index_165 VALUES
        (1, 'code_articles',        'idx_code_articles_numero',  'code_articles_numero_key'),
        (2, 'bdef_secteur_alias',   'idx_bdef_alias_lookup',     'bdef_secteur_alias_niveau_libelle_brut_key'),
        (3, 'zone_entreprises',     'idx_zone_entreprises_zone', 'zone_entreprises_zone_id_entreprise_id_key'),
        (4, 'ref_pays_groupements', 'idx_pays_grp_pays',         'ref_pays_groupements_pkey');

    v_fonctions_remise := ARRAY(SELECT to_regprocedure('public.' || f || '()') FROM unnest(v_remise) AS f
                                 WHERE to_regprocedure('public.' || f || '()') IS NOT NULL);

    -- ── 1. Les verrous, tous d'un coup et sans attendre ──────────────────────
    FOR r IN
        SELECT DISTINCT t FROM (
            SELECT tbl FROM liens_165 UNION ALL SELECT cible FROM liens_165
            UNION ALL SELECT tbl FROM index_165 UNION ALL SELECT unnest(v_tables_maj)
            UNION ALL SELECT unnest(ARRAY['entreprises_points_focaux', 'porteurs_projets', 'projets', 'users'])) AS l(t)
    LOOP
        IF to_regclass('public.' || quote_ident(r.t)) IS NULL THEN
            RAISE EXCEPTION '165 : la table public.% est absente. Rien n''est modifié.', r.t;
        END IF;
    END LOOP;
    SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY n.nspname, c.relname)
      INTO v_liste
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.oid IN (
            SELECT to_regclass('public.' || quote_ident(t))::oid FROM (
                SELECT tbl FROM liens_165 UNION SELECT cible FROM liens_165 UNION SELECT tbl FROM index_165
                UNION SELECT unnest(v_tables_maj)
                UNION SELECT unnest(ARRAY['entreprises_points_focaux', 'porteurs_projets', 'projets', 'users'])) AS l(t)
            UNION
            SELECT g.tgrelid FROM pg_trigger g WHERE g.tgfoid = ANY (v_fonctions_remise));
    v_fin := clock_timestamp() + interval '60 seconds';
    LOOP
        BEGIN
            EXECUTE 'LOCK TABLE ' || v_liste || ' IN ACCESS EXCLUSIVE MODE NOWAIT';
            EXIT;
        EXCEPTION WHEN lock_not_available THEN
            v_prise := SQLERRM;
        END;
        IF clock_timestamp() >= v_fin THEN
            RAISE EXCEPTION '165 : % — essayé pendant 60 s : une autre connexion tient la table (une transaction restée ouverte ?). Rien n''est modifié ; relancer une fois la table libre.', v_prise;
        END IF;
        PERFORM pg_sleep(0.1);
    END LOOP;
    -- Verrous pris : plus rien ne devrait attendre. Si un objet imprévu (un
    -- compteur, une fonction) était pris ailleurs, mieux vaut échouer vite que
    -- faire attendre l'API derrière ces tables
    PERFORM set_config('lock_timeout', '5s', true);

    -- ── 2. Les gardes, toutes avant le premier changement ────────────────────

    -- 2a. La clé primaire des points focaux d'entreprise
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.entreprises_points_focaux'::regclass AND contype = 'p') THEN
        RAISE EXCEPTION '165 : entreprises_points_focaux a déjà une clé primaire, sous un autre nom. Rien n''est modifié.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.entreprises_points_focaux'::regclass
                    AND attname = 'id' AND attnotnull AND NOT attisdropped) THEN
        RAISE EXCEPTION '165 : entreprises_points_focaux.id devrait exister et être obligatoire. Rien n''est modifié.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.entreprises_points_focaux GROUP BY id HAVING count(*) > 1) THEN
        RAISE EXCEPTION '165 : deux points focaux d''entreprise partagent un même identifiant (entreprises_points_focaux.id). Rien n''est modifié : donner un nouvel identifiant à l''un des deux, puis relancer.';
    END IF;

    -- 2b. Les liens : aucun lien existant sur la colonne, aucune valeur orpheline
    FOR r IN SELECT * FROM liens_165 ORDER BY rang LOOP
        IF EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
                    WHERE k.conrelid = ('public.' || r.tbl)::regclass AND k.contype = 'f' AND a.attname = r.col) THEN
            RAISE EXCEPTION '165 : %.% a déjà une clé étrangère. Rien n''est modifié.', r.tbl, r.col;
        END IF;
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I s WHERE s.%I IS NOT NULL '
                       'AND NOT EXISTS (SELECT 1 FROM public.%I c WHERE c.id = s.%I))', r.tbl, r.col, r.cible, r.col)
           INTO v_ok;
        IF v_ok THEN
            RAISE EXCEPTION '165 : % qui n''existe plus (%.% → %). Rien n''est modifié : corriger ces fiches (choisir un élément existant ou vider le champ), puis relancer.',
                r.libelle, r.tbl, r.col, r.cible;
        END IF;
    END LOOP;

    -- 2c. Les fonctions qui partent : ni citées par une autre, ni utilisées ailleurs
    FOREACH v_nom IN ARRAY v_mortes || v_remise || v_copie LOOP
        v_oid := to_regprocedure('public.' || v_nom || '()');
        CONTINUE WHEN v_oid IS NULL;
        SELECT string_agg(DISTINCT p.oid::regprocedure::text, ', ') INTO v_qui
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
         WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND l.lanname IN ('plpgsql', 'sql')
           AND p.oid <> v_oid AND p.prosrc ~* ('\m' || v_nom || '\M');
        IF v_qui IS NOT NULL THEN
            RAISE EXCEPTION '165 : la fonction %() est encore citée par %. Rien n''est modifié.', v_nom, v_qui;
        END IF;
        SELECT string_agg(pg_describe_object(d.classid, d.objid, d.objsubid), ', ') INTO v_qui
          FROM pg_depend d
         WHERE d.refclassid = 'pg_proc'::regclass AND d.refobjid = v_oid AND d.deptype = 'n'
           AND NOT (d.classid = 'pg_trigger'::regclass AND (
                    v_oid = ANY (v_fonctions_remise)
                 OR (v_nom = v_copie AND d.objid = (SELECT g.oid FROM pg_trigger g
                                                     WHERE g.tgrelid = 'public.projets'::regclass AND g.tgname = 'trg_projets_updated'))));
        IF v_qui IS NOT NULL THEN
            RAISE EXCEPTION '165 : la fonction %() sert encore : %. Rien n''est modifié.', v_nom, v_qui;
        END IF;
    END LOOP;
    IF to_regprocedure('public.set_updated_at()') IS NULL THEN
        RAISE EXCEPTION '165 : la fonction set_updated_at() est absente. Rien n''est modifié.';
    END IF;

    -- 2d. Les index : chacun reste couvert par un index unique, qui commence par les mêmes colonnes
    FOR r IN SELECT * FROM index_165 ORDER BY rang LOOP
        CONTINUE WHEN to_regclass('public.' || r.idx) IS NULL;
        SELECT EXISTS (
            SELECT 1
              FROM pg_index a JOIN pg_class ca ON ca.oid = a.indexrelid
              JOIN pg_index b ON b.indrelid = a.indrelid AND b.indexrelid = to_regclass('public.' || r.couvert_par)
              JOIN pg_class cb ON cb.oid = b.indexrelid
             WHERE a.indexrelid = to_regclass('public.' || r.idx)
               AND a.indrelid = ('public.' || r.tbl)::regclass
               AND ca.relam = (SELECT oid FROM pg_am WHERE amname = 'btree') AND cb.relam = ca.relam
               AND NOT a.indisunique AND b.indisunique AND b.indisvalid AND b.indisready
               AND a.indpred IS NULL AND b.indpred IS NULL AND a.indexprs IS NULL AND b.indexprs IS NULL
               AND (b.indkey::text = a.indkey::text OR b.indkey::text LIKE a.indkey::text || ' %')
               AND (b.indclass::text = a.indclass::text OR b.indclass::text LIKE a.indclass::text || ' %')
               AND (b.indcollation::text = a.indcollation::text OR b.indcollation::text LIKE a.indcollation::text || ' %')
               AND (b.indoption::text = a.indoption::text OR b.indoption::text LIKE a.indoption::text || ' %')
               AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = a.indexrelid))
          INTO v_ok;
        IF NOT v_ok THEN
            RAISE EXCEPTION '165 : l''index % ne serait plus couvert par % (index modifié ?). Rien n''est modifié.', r.idx, r.couvert_par;
        END IF;
    END LOOP;

    -- 2e. Le compteur de porteurs_projets : celui de la colonne, et l'ancien, inutilisé
    IF NOT EXISTS (SELECT 1 FROM pg_depend d JOIN pg_attrdef ad ON ad.oid = d.objid
                    WHERE d.classid = 'pg_attrdef'::regclass AND d.refobjid = to_regclass('public.porteurs_projets_id_seq')
                      AND ad.adrelid = 'public.porteurs_projets'::regclass
                      AND ad.adnum = (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.porteurs_projets'::regclass AND attname = 'id')) THEN
        RAISE EXCEPTION '165 : porteurs_projets.id devrait tirer ses valeurs de porteurs_projets_id_seq. Rien n''est modifié.';
    END IF;
    IF to_regclass('public.projet_moa_id_seq') IS NOT NULL
       AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid = to_regclass('public.projet_moa_id_seq') AND d.deptype = 'n') THEN
        RAISE EXCEPTION '165 : le compteur projet_moa_id_seq sert encore. Rien n''est modifié.';
    END IF;

    -- 2f. Les tables à updated_at : la colonne existe
    FOREACH v_nom IN ARRAY v_tables_maj || 'projets'::text LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = ('public.' || v_nom)::regclass
                        AND attname = 'updated_at' AND NOT attisdropped) THEN
            RAISE EXCEPTION '165 : %.updated_at est absente. Rien n''est modifié.', v_nom;
        END IF;
    END LOOP;

    -- ── 3. Les changements ───────────────────────────────────────────────────

    -- 3a. Points focaux d'entreprise : la clé primaire, et plus de défaut 0
    ALTER TABLE public.entreprises_points_focaux ADD CONSTRAINT entreprises_points_focaux_pkey PRIMARY KEY (id);
    IF (SELECT pg_get_expr(ad.adbin, ad.adrelid) FROM pg_attrdef ad JOIN pg_attribute a ON a.attrelid = ad.adrelid AND a.attnum = ad.adnum
         WHERE ad.adrelid = 'public.entreprises_points_focaux'::regclass AND a.attname = 'entreprise_id') = '0' THEN
        ALTER TABLE public.entreprises_points_focaux ALTER COLUMN entreprise_id DROP DEFAULT;
    END IF;
    RAISE NOTICE '165 : entreprises_points_focaux a sa clé primaire (id) ; entreprise_id n''a plus de défaut';

    -- 3b. Les sept liens
    FOR r IN SELECT * FROM liens_165 ORDER BY rang LOOP
        EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I (id) ON DELETE %s',
                       r.tbl, r.tbl || '_' || r.col || '_fkey', r.col, r.cible, r.suppression);
        RAISE NOTICE '165 : lien posé, %.% → %', r.tbl, r.col, r.cible;
    END LOOP;

    -- 3c. Plus de remise à 1 des compteurs
    FOR r IN SELECT g.tgname, g.tgrelid::regclass AS rel FROM pg_trigger g
              WHERE g.tgfoid = ANY (v_fonctions_remise) ORDER BY g.tgrelid::regclass::text, g.tgname LOOP
        EXECUTE format('DROP TRIGGER %I ON %s', r.tgname, r.rel);
        RAISE NOTICE '165 : déclencheur retiré, % sur % (remise à 1 du compteur)', r.tgname, r.rel;
    END LOOP;
    FOREACH v_nom IN ARRAY v_remise LOOP
        CONTINUE WHEN to_regprocedure('public.' || v_nom || '()') IS NULL;
        EXECUTE format('DROP FUNCTION public.%I() RESTRICT', v_nom);
        RAISE NOTICE '165 : fonction retirée, %()', v_nom;
    END LOOP;

    -- 3d. porteurs_projets : son compteur, ses noms
    IF to_regclass('public.projet_moa_id_seq') IS NOT NULL THEN
        DROP SEQUENCE public.projet_moa_id_seq RESTRICT;
    END IF;
    ALTER SEQUENCE public.porteurs_projets_id_seq AS integer OWNED BY public.porteurs_projets.id;
    SELECT max(id) INTO v_max FROM public.porteurs_projets;
    SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END INTO v_dernier FROM public.porteurs_projets_id_seq;
    IF v_max IS NOT NULL AND v_max > v_dernier THEN
        PERFORM setval('public.porteurs_projets_id_seq', v_max);
        RAISE NOTICE '165 : compteur de porteurs_projets recalé sur le plus grand identifiant';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.porteurs_projets'::regclass AND conname = 'projet_moa_pkey') THEN
        ALTER TABLE public.porteurs_projets RENAME CONSTRAINT projet_moa_pkey TO porteurs_projets_pkey;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.porteurs_projets'::regclass AND conname = 'projet_moa_projet_id_fkey') THEN
        ALTER TABLE public.porteurs_projets RENAME CONSTRAINT projet_moa_projet_id_fkey TO porteurs_projets_projet_id_fkey;
    END IF;
    RAISE NOTICE '165 : porteurs_projets, compteur rattaché à id, ancien compteur projet_moa_id_seq retiré, contraintes renommées';

    -- 3e. updated_at, tenu par set_updated_at() partout
    IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.projets'::regclass AND tgname = 'trg_projets_updated') THEN
        DROP TRIGGER trg_projets_updated ON public.projets;
        CREATE TRIGGER trg_projets_updated_at BEFORE UPDATE ON public.projets
            FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
        RAISE NOTICE '165 : updated_at des projets tenu par set_updated_at(), comme ailleurs';
    END IF;
    FOREACH v_nom IN ARRAY v_tables_maj LOOP
        CONTINUE WHEN EXISTS (SELECT 1 FROM pg_trigger g
                               WHERE g.tgrelid = ('public.' || v_nom)::regclass AND NOT g.tgisinternal
                                 AND g.tgfoid = 'public.set_updated_at()'::regprocedure);
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
                       'trg_' || v_nom || '_updated_at', v_nom);
        v_noms := v_noms || v_nom;
    END LOOP;
    RAISE NOTICE '165 : updated_at désormais tenu à jour sur %', array_to_string(v_noms, ', ');

    -- 3f. Les fonctions mortes
    FOREACH v_nom IN ARRAY v_mortes || v_copie LOOP
        CONTINUE WHEN to_regprocedure('public.' || v_nom || '()') IS NULL;
        EXECUTE format('DROP FUNCTION public.%I() RESTRICT', v_nom);
        RAISE NOTICE '165 : fonction retirée, %()', v_nom;
    END LOOP;

    -- 3g. Les index en double
    FOR r IN SELECT * FROM index_165 ORDER BY rang LOOP
        CONTINUE WHEN to_regclass('public.' || r.idx) IS NULL;
        EXECUTE format('DROP INDEX public.%I RESTRICT', r.idx);
        RAISE NOTICE '165 : index retiré, % (doublait %)', r.idx, r.couvert_par;
    END LOOP;

    -- 3h. Le rôle par défaut des comptes
    ALTER TABLE public.users ALTER COLUMN role SET DEFAULT 'agent';
    RAISE NOTICE '165 : users.role a pour défaut « agent »';
END
$migration$;

COMMIT;
