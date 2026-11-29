/** Le rang d'une ligne de classement — LA MÊME PASTILLE DANS TOUS LES TABLEAUX.
 *
 *  Elle variait d'un tableau à l'autre : 20 ou 22 px, ronde ou en gélule, et,
 *  hors du podium, blanche, bleu pâle ou grise, le chiffre gris ou foncé. Il
 *  n'en reste qu'une, celle des classements de zone de l'accueil.
 *
 *  Le podium (les trois premiers) et la ligne mise en avant (le Sénégal) sont
 *  pleins, dans l'accent du tableau — le bleu par défaut, l'orange là où le
 *  tableau parle d'importations. Les autres rangs sont sur un bleu très pâle,
 *  le chiffre en gris foncé.
 *
 *  UN BLOC À LA LARGEUR DE SON CONTENU, PAS UNE BOÎTE EN LIGNE. En ligne, la
 *  pastille se posait sur la ligne de base du texte et tombait sous le centre
 *  de sa rangée ; en bloc, c'est son conteneur (cellule ou ligne flex) qui la
 *  centre. En gélule — rayon 10, largeur minimale 20 —, elle reste ronde
 *  jusqu'à deux chiffres et s'allonge au-delà. */
export default function PastilleRang({ n, fort, accent = "var(--bleu)" }: {
  n: number;
  /** Pleine : le podium par défaut (n ≤ 3), ou la ligne mise en avant. */
  fort?: boolean;
  /** La teinte de la pastille pleine. */
  accent?: string;
}) {
  const plein = fort ?? n <= 3;
  return (
    <span style={{ display: "flex", width: "fit-content", flexShrink: 0,
      alignItems: "center", justifyContent: "center",
      minWidth: 20, height: 20, padding: "0 3px", borderRadius: 10,
      fontSize: 10, fontWeight: 800, fontVariantNumeric: "tabular-nums",
      background: plein ? accent : "var(--bleu-voile)",
      color: plein ? "var(--sur-bleu)" : "var(--texte)" }}>{n}</span>
  );
}
