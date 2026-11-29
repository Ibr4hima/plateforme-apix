import { X } from "lucide-react";

/** La croix qui retire une sélection depuis son étiquette, dans les vues
 *  comparées (pays, groupements, secteurs, activités). LA MÊME PARTOUT : elle
 *  n'existait que dans trois vues sur cinq, chacune avec la sienne. Gris
 *  neutre, foncée au survol et au clavier (classe bouton-retirer). */
export default function BoutonRetirer({ nom, onClick }: { nom: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="bouton-retirer"
      aria-label={`Retirer ${nom}`} title={`Retirer ${nom}`}>
      <X size={11} strokeWidth={2.25} />
    </button>
  );
}
