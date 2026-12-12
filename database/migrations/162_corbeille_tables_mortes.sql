-- =============================================================================
-- 162 — Onze tables mortes vers la corbeille
-- =============================================================================
--
-- Suite du nettoyage de la base (161). Plus rien ne se sert de ces tables :
-- le code qui les lisait ou les écrivait est parti dans la publication
-- précédente. Pendant le déploiement, l'ancien backend tourne quelques
-- secondes sur le nouveau schéma : il ne les touchait déjà plus. Elles vont
-- dans la corbeille avec leurs données, et se rétablissent une à une :
--   SELECT corbeille.retablir('<table>');
-- La raison de chaque retrait est écrite dans corbeille.journal.
--
-- LES DÉCLENCHEURS DES PHASES DE PROJET. trg_fermer_phase, sur projet_phases,
-- appelait fermer_phase_precedente(), dont le code nomme la table : la garde
-- de la corbeille refuserait le déplacement. Le déclencheur et sa fonction
-- sont retirés d'abord ; leur définition reste dans 116_baseline_schema.sql.
-- trg_reset_seq_phases part aussi : il remettait le compteur d'identifiants à
-- 1 quand la table se vidait, un défaut corrigé pour les autres tables à une
-- étape suivante du nettoyage.
-- =============================================================================

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.projet_phases') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_fermer_phase ON public.projet_phases;
        DROP TRIGGER IF EXISTS trg_reset_seq_phases ON public.projet_phases;
    END IF;
END
$$;
DROP FUNCTION IF EXISTS public.fermer_phase_precedente();

-- Un seul bloc : la sortie du déploiement ne montre que les avis « déplacée ».
DO $$
BEGIN
    PERFORM corbeille.deplacer_tables(
        ARRAY['prospect_contact_historique'],
        '162_corbeille_tables_mortes.sql',
        'Historique des contacts de prospects : aucune ligne de code ne le lisait ni ne l''écrivait.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['projet_phases'],
        '162_corbeille_tables_mortes.sql',
        'Phases de projet : seule l''API /suivi-projets s''en servait, et aucun écran ne l''appelait ; elle est retirée.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['intentions_investissement'],
        '162_corbeille_tables_mortes.sql',
        'Intentions d''investissement : jamais saisies ; seuls deux compteurs de /dashboard/stats les lisaient, et aucun écran ne les affichait.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['avantages_incitations_selections'],
        '162_corbeille_tables_mortes.sql',
        'Types d''avantages cochés sur une fiche : affichés par les opportunités, mais aucun écran ne les saisissait.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['bdef_import_revue'],
        '162_corbeille_tables_mortes.sql',
        'Journal des secteurs à valider d''un import BDEF : l''écran d''import lit cette liste dans la réponse de l''import, jamais dans la table.'
    );

    -- Les trois ensemble : leurs liens internes suivent dans la corbeille.
    PERFORM corbeille.deplacer_tables(
        ARRAY['ref_correspondances_naema', 'ref_classification_items', 'ref_classifications'],
        '162_corbeille_tables_mortes.sql',
        'Ancien système de nomenclatures, remplacé par les tables CITI et NACE ; aucun écran n''appelait son API, retirée.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['ide_kpis_config'],
        '162_corbeille_tables_mortes.sql',
        'Configuration des indicateurs IDE : aucun écran n''appelait son API ; le site calcule lui-même les indicateurs.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['ide_analyses'],
        '162_corbeille_tables_mortes.sql',
        'Analyses éditoriales IDE : aucun écran ne les affichait ni ne les saisissait ; leur API est retirée.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['ide_pays_config'],
        '162_corbeille_tables_mortes.sql',
        'Pays suivis par la synchronisation CNUCED : lue seulement par un script jamais lancé, retiré avec elle ; la liste des pays est dans ref_pays.'
    );
END
$$;

COMMIT;
