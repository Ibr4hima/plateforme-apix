-- =============================================================================
-- 168 — Le statut enregistré des accords, vers la corbeille
-- =============================================================================
--
-- Suite de l'étape 7B. La table accords_traites portait une colonne statut.
-- Elle recevait « en vigueur » à la création, quelles que soient les dates, et
-- seule une tâche nocturne la passait à « expiré ». Le site et l'application
-- calculaient déjà le statut d'après les dates. Depuis la publication
-- précédente, l'API le calcule aussi (models/accord.py), et plus rien n'écrit
-- la colonne.
--
-- RIEN N'EST PERDU. Comme pour la 164, les valeurs sont copiées dans la
-- corbeille avant le retrait, chacune avec la clé de sa ligne :
--
--     corbeille."accords_traites__statut"   (id, statut)
--
-- et le journal garde le SQL qui remet la colonne en place, avec son type, son
-- défaut, sa contrainte (les cinq valeurs permises) et son index :
--
--     SELECT corbeille.retablir('accords_traites.statut');
--
-- LA GARDE. La colonne ne disait rien de plus que les dates tant qu'elle valait
-- « en vigueur » (le défaut) ou « expiré » pour un accord échu (la tâche
-- nocturne). Toute autre valeur aurait été saisie à la main, par l'API : un
-- accord « suspendu », « en négociation », « signé non ratifié », ou « expiré »
-- alors que ses dates ne le disent pas. Si un tel accord existe, la migration
-- s'arrête sans rien modifier, sans nommer ni compter les accords. Pour les
-- voir :
--
--     SELECT id, titre, statut, date_signature, date_entree_vigueur, date_expiration
--       FROM accords_traites
--      WHERE statut IS NOT NULL AND statut <> 'en_vigueur'
--        AND NOT (statut = 'expire' AND COALESCE(date_expiration < CURRENT_DATE, false));
--
-- Les gardes de la 164 s'ajoutent à celle-ci : une vue, un index ou une
-- contrainte sur plusieurs colonnes, ou une fonction qui nommerait encore la
-- colonne arrête tout.
--
-- LES VERROUS. Ceux de la 164 : la table est verrouillée sans attendre. Si
-- elle est prise, l'essai reprend un dixième de seconde plus tard, pendant une
-- minute au plus.
--
-- La sortie du déploiement est publique. Elle ne montre qu'un avis
-- « déplacée », et aucun nombre tiré des données.
-- =============================================================================

BEGIN;

DO $migration$
DECLARE
    m       CONSTANT text   := '168_corbeille_statut_accords.sql';
    v_col   CONSTANT text[] := ARRAY['accords_traites.statut'];
    v_saisi boolean;
BEGIN
    -- ── 0. Déjà passée ? Plus de colonne statut ──────────────────────────────
    IF to_regclass('public.accords_traites') IS NULL THEN
        RAISE EXCEPTION '168 : la table public.accords_traites est absente. Rien n''est modifié.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = 'public.accords_traites'::regclass AND attname = 'statut'
                      AND attnum > 0 AND NOT attisdropped) THEN
        RAISE NOTICE '168 : déjà appliquée, rien à faire';
        RETURN;
    END IF;
    IF to_regprocedure('corbeille.deplacer_colonnes(text[], text, text)') IS NULL
       OR to_regprocedure('corbeille.verrouiller_colonnes(text[], integer)') IS NULL THEN
        RAISE EXCEPTION '168 : les fonctions de la corbeille manquent (la 164 doit passer avant). Rien n''est modifié.';
    END IF;

    -- ── 1. La table, verrouillée sans attendre ───────────────────────────────
    PERFORM corbeille.verrouiller_colonnes(v_col);

    -- ── 2. La garde : aucun statut saisi à la main ───────────────────────────
    SELECT EXISTS (SELECT 1 FROM public.accords_traites
                    WHERE statut IS NOT NULL AND statut <> 'en_vigueur'
                      AND NOT (statut = 'expire' AND COALESCE(date_expiration < CURRENT_DATE, false)))
      INTO v_saisi;
    IF v_saisi THEN
        RAISE EXCEPTION '168 : des accords portent un statut saisi à la main (suspendu, en négociation, signé non ratifié, ou expiré alors que leurs dates ne le disent pas). Rien n''est modifié : les examiner avec la requête en tête de ce fichier, puis relancer.';
    END IF;

    -- ── 3. Le déplacement, avec les gardes de la 164 ─────────────────────────
    PERFORM corbeille.deplacer_colonnes(v_col, m,
        'Le statut enregistré d''un accord : « en vigueur » à la création quelles que soient les dates, '
        '« expiré » par une tâche nocturne. La plateforme le calcule d''après les dates depuis l''étape 7B.');
END
$migration$;

COMMIT;
