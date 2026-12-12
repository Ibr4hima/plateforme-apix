-- =============================================================================
-- 163 — L'outil de correspondance CITI/NACE ↔ NAEMA et les types d'avantages
--       vers la corbeille
-- =============================================================================
--
-- Suite du nettoyage de la base (161, 162). Le code qui se servait de ces
-- onze tables est parti dans la publication précédente :
--
--   · l'outil « Tableaux de correspondance » : sa page d'administration,
--     fermée sur le site déployé, et son API /classifications. Les tables :
--     les nomenclatures CITI Rév.4 et NACE Rév.2, de la section à la classe,
--     et leurs liens avec les activités NAEMA ;
--   · les types d'avantages (API /ref-avantages) : plus aucune fiche ne les
--     cite depuis que les sélections qui les cochaient sont parties en 162.
--
-- Les tables du commerce extérieur NACE restent où elles sont : nace_pays,
-- nace_principaux_produits, nace_produits_regroupes, nace_groupe_utilisation,
-- nace_chapitres, nace_continents, nace_regions. Elles nourrissent la page
-- Statistiques et sont rechargées à chaque déploiement.
--
-- Les liens des correspondances vers ref_activites (la NAEMA, vivante) sont
-- retirés, et leur recréation est écrite dans le journal. Les liens internes
-- à chaque nomenclature suivent les tables. Rétablir une table :
--   SELECT corbeille.retablir('<table>');
-- Pour rétablir les sélections d'avantages (162), rétablir d'abord
-- ref_avantages_types : leur lien vers elle se recrée au passage.
--
-- LES DROITS D'ACCÈS. Un compte Admin+ pouvait garder cochées trois pages qui
-- n'existent plus : « classifications » (l'outil ci-dessus), « intentions »
-- et « analyse », deux modules dont les tables sont parties en 162. L'API ne
-- les montre plus et ne les propose plus ; elles sont effacées des comptes.
-- =============================================================================

BEGIN;

-- Un seul bloc : la sortie du déploiement, publique, ne montre que les avis
-- « déplacée », sans aucun compte de lignes.
DO $$
BEGIN
    UPDATE public.users
       SET modules = array_remove(array_remove(array_remove(modules,
                         'classifications'), 'intentions'), 'analyse')
     WHERE modules && ARRAY['classifications', 'intentions', 'analyse']::text[];

    -- Chaque nomenclature d'un bloc : ses liens internes suivent dans la corbeille.
    PERFORM corbeille.deplacer_tables(
        ARRAY['citi_naema_correspondances', 'citi_classes', 'citi_groupes', 'citi_divisions', 'citi_sections'],
        '163_corbeille_correspondances_et_types_avantages.sql',
        'Nomenclature CITI Rév.4 et ses correspondances avec la NAEMA : seul l''outil « Tableaux de correspondance » s''en servait ; sa page et son API sont retirées.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['nace_naema_correspondances', 'nace_classes', 'nace_groupes', 'nace_divisions', 'nace_sections'],
        '163_corbeille_correspondances_et_types_avantages.sql',
        'Nomenclature NACE Rév.2 et ses correspondances avec la NAEMA : seul l''outil « Tableaux de correspondance » s''en servait ; sa page et son API sont retirées. Les tables du commerce extérieur NACE restent.'
    );

    PERFORM corbeille.deplacer_tables(
        ARRAY['ref_avantages_types'],
        '163_corbeille_correspondances_et_types_avantages.sql',
        'Types d''avantages : seules les sélections parties en 162 les citaient ; aucun écran ne les montrait, et leur API est retirée.'
    );
END
$$;

COMMIT;
