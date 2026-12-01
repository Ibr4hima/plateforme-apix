"use client";

// En-tête de page de l'espace d'administration – le gabarit commun.
//
// IL REMPLIT LA BARRE DU HAUT, celle des pages publiques (voir AdminChrome) :
// son titre et son compte, ses onglets juste après, puis à droite ses outils
// – la loupe et le « + ». C'est exactement la barre publique (BarreTitre) :
// blanche, sur toute la largeur, le logo et un filet avant le titre, les
// onglets à sa suite ; seules les commandes de droite changent, « accueil » et
// « menu » y cédant la place aux outils.
//
// Il est rendu dans la page et fixé sur la barre par la coquille (classe
// `entete-page`) : servi avec la page, il est là dès le premier affichage. Il
// ne quitte jamais l'écran quand la liste défile.
//
// LE BLEU, PAS L'ORANGE : le bleu est la couleur de la plateforme, il porte
// les actions ici comme partout ailleurs.

import React from "react";
import { usePathname } from "next/navigation";
import { MODULES_ADMIN } from "@/components/admin/navAdmin";
import { IconeMaterial } from "@/components/admin/UIAdmin";
import { TITRE_BARRE } from "@/components/admin/barreAdmin";

/** Le pictogramme du module courant – CELUI DE LA BARRE LATÉRALE, pris à la
 *  même source.
 *
 *  POURQUOI IL N'EST PAS PASSÉ EN PARAMÈTRE. Chaque page choisissait le sien
 *  dans lucide, et la barre latérale le sien dans Material Symbols : le même
 *  module se présentait donc sous deux dessins selon qu'on le lisait dans le
 *  menu ou dans la page. Deux sources, deux vérités, et une dérive garantie
 *  au premier module ajouté.
 *
 *  Les états vides vont donc le chercher dans `navAdmin.ts`, d'après l'adresse
 *  courante. Il n'y a plus rien à tenir en accord : changer l'icône du menu
 *  change celle de la page, et une page ne PEUT PLUS en afficher une autre.
 *
 *  Il est rendu PLEIN, comme l'entrée active du menu : c'est la même page, elle
 *  se signale des deux côtés de la même façon. */
export function IconeModule({ taille = 20 }: { taille?: number }) {
  const pathname = usePathname() || "";
  const item = MODULES_ADMIN.find(
    m => m.type === "link" && (pathname === m.href || pathname.startsWith(m.href + "/")));
  const nom = item && item.type === "link" ? item.icon : null;
  if (!nom) return null;
  return (
    <span className="material-symbols-outlined" aria-hidden
      style={{ fontSize: taille, lineHeight: 1, fontVariationSettings:
        "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}>{nom}</span>
  );
}

/** Le compte du module, contre le titre : la pastille des onglets publics
    (BarreTitreSegment), dans son ton actif. */
const PASTILLE_TITRE: React.CSSProperties = {
  fontSize: 10.5, fontWeight: 700, lineHeight: 1, padding: "2px 7px", borderRadius: 6,
  fontVariantNumeric: "tabular-nums", background: "var(--bleu-voile)", color: "var(--bleu)", flexShrink: 0,
};

export default function EnteteAdmin({ titre, compteur, recherche, action, children }: {
  titre: string;
  /** Le nombre d'éléments du module. Affiché en pastille contre le titre. */
  compteur?: number | null;
  /** Le champ de recherche, à droite – replié en loupe (ChampRecherche « arrondi »). */
  recherche?: React.ReactNode;
  /** L'action principale, à droite : le « + » (BoutonPrincipal). Une seule. */
  action?: React.ReactNode;
  /** Les onglets de la page, juste après le titre, comme sur les pages publiques. */
  children?: React.ReactNode;
}) {
  return (
    <div className="entete-page">
      <span style={{ display: "inline-flex", alignItems: "center", gap: 10, minWidth: 0, flexShrink: 0 }}>
        <h1 style={TITRE_BARRE}>{titre}</h1>
        {compteur != null && <span style={PASTILLE_TITRE}>{compteur}</span>}
      </span>
      {children}
      {(recherche || action) && (
        // `line-height: 0`, comme les commandes publiques (NavActions) : la
        // rangée ne garde pas la demi-ligne de texte de ses boutons.
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flexShrink: 0, lineHeight: 0 }}>
          {recherche}
          {action}
        </div>
      )}
    </div>
  );
}

/** Le bouton d'action principale d'une page d'administration : plein bleu, un
    seul par page. Plein et non contourné parce qu'il est l'unique action qui
    CRÉE quelque chose ; tout le reste de la page modifie l'existant.

    UN CARRÉ BLEU ET UN « + », sans libellé : « + Ajouter un événement »
    répétait ce que le titre de la page dit déjà. Le libellé demeure dans
    l'infobulle et dans le nom accessible – un bouton sans texte doit se
    nommer pour qui ne le voit pas. 36 px de côté, la hauteur de la loupe
    qu'il voisine. */
export function BoutonPrincipal({ onClick, children }: {
  onClick: () => void;
  /** Ce que le bouton crée – « Ajouter un événement » : son infobulle et son nom. */
  children: string;
}) {
  return (
    <button type="button" className="ro-w ds-bouton ds-bouton--primaire" onClick={onClick}
      aria-label={children} title={children}
      style={{ width: 36, height: 36, padding: 0, flexShrink: 0 }}>
      <IconeMaterial nom="add" taille={22} graisse={500} />
    </button>
  );
}
