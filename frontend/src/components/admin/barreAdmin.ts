// La barre du haut de l'administration – les cotes que la coquille
// (AdminChrome) et l'en-tête des pages (EnteteAdmin) partagent. À part, pour
// qu'aucun des deux n'importe l'autre.
//
// Ce sont celles de la barre des pages publiques (BarreTitre) : 24 px de
// marge, le logo de 34 px de haut, un écart de 16, le filet vertical d'un
// pixel, un écart de 16, puis le titre.

import type React from "react";

/** La hauteur de la barre, filet compris : 64 px de contenu, celle de la barre
    des pages publiques, et son filet d'un pixel. Le menu de gauche se colle
    dessous. */
export const HAUTEUR_BARRE_ADMIN = 65;

/** La marge de la barre, à gauche du logo et à droite des commandes. */
export const MARGE_BARRE = 24;

/** Le logo : 34 px de haut, et la largeur qui garde ses proportions
    (595 × 337) – posée, et non laissée au calcul, parce que la place du titre
    en dépend. */
export const LOGO_BARRE = { largeur: 60, hauteur: 34 };

/** Le bord gauche du titre : la marge, le logo, l'écart, le filet, l'écart.
    L'en-tête de la page s'y pose. */
export const GAUCHE_TITRE_BARRE = MARGE_BARRE + LOGO_BARRE.largeur + 16 + 1 + 16;

/** Le titre de la barre : celui des pages publiques, au pixel. */
export const TITRE_BARRE: React.CSSProperties = {
  fontWeight: 800, fontSize: 22, color: "var(--encre)", lineHeight: 1.25, margin: 0,
  whiteSpace: "nowrap", letterSpacing: "-0.02em",
};
