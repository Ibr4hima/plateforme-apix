"use client";

// Fiche avantages & incitations d'une activité – page Opportunités et
// recherche globale. Bâtie sur la fiche modale commune (FicheModal), dans le
// dessin des autres fiches :
//   en-tête   – le secteur en surtitre ; l'activité ;
//   faits     – sa branche, dans un aplat ;
//   rubriques – la description des avantages, les documents.
// (Le compte d'« avantages accordés » est parti avec les types cochés, jamais
// saisis : il affichait « Aucun » sur toutes les fiches.)

import { useDonnees } from "@/lib/donnees";
import { useOuvertureFiche } from "@/lib/ouvertureFiche";
import FicheModal, { FicheAttente, FicheDocuments, FicheFait, FicheFaits, FicheRubrique, FicheTexte } from "@/components/shared/FicheModal";

import { API_BASE as API } from "@/lib/api";

// `avg` peut n'être que la tuile (activité, secteur, branche) : la fiche
// entière – texte, documents –, souvent déjà en cache depuis le survol de la
// tuile, est attendue 0,4 s au plus avant d'ouvrir la fiche
// (lib/ouvertureFiche) ; au-delà, la fiche s'ouvre sur la tuile et ce qui
// manque arrive à sa place.
export default function AvantageVueModal({ avg: a, onClose }: { avg: any; onClose: () => void }) {
  const qFiche = useDonnees<any>(`${API}/opportunites/avantages/${a.id}`);
  const complet = !!qFiche.data;
  const prete = useOuvertureFiche(a.id, complet);
  if (!prete) return null;

  const d = qFiche.data ?? a;

  return (
    <FicheModal titre={d.activite_nom} onClose={onClose} maxWidth={720}
      surtitre={d.secteur_nom && <span className="fiche-surtitre-texte">{d.secteur_nom}</span>}>

      <FicheFaits>
        <FicheFait libelle="Branche" vide={!d.branche_nom}>{d.branche_nom || "Non renseignée"}</FicheFait>
      </FicheFaits>

      {/* La description : en attente tant que la fiche n'est pas complète */}
      {!complet ? (
        <FicheRubrique titre="Description"><FicheAttente lignes={4} /></FicheRubrique>
      ) : d.avantages ? (
        <FicheRubrique titre="Description" arrivee><FicheTexte html={d.avantages} /></FicheRubrique>
      ) : null}

      {complet && (
        <FicheDocuments fichiers={d.fichiers || []} arrivee contexte={d.activite_nom}
          hrefDe={f => `${API}/opportunites/avantages/${d.id}/fichiers/${f.id}/download`} />
      )}
    </FicheModal>
  );
}
