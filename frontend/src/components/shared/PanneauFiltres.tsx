"use client";
/**
 * Coquille du panneau latéral de filtres – LA version unique.
 *
 * Accords, Événements et Entreprises portaient chacune ~70 lignes identiques :
 * poignée de redimensionnement, en-tête « FILTRES » avec compteur, bouton de
 * réinitialisation, champ de recherche. Trois copies qui avaient déjà commencé
 * à dériver (libellés d'aria, tailles). Les pages ne fournissent plus que
 * leurs sections de filtres en enfants.
 *
 * LE PANNEAU EST FIXE. Il ne se replie plus : le bouton qui le réduisait à une
 * bande de 52 px a quitté toutes les pages, les filtres restent sous les yeux.
 * Sa largeur se règle toujours à la poignée de son bord droit.
 */
import { Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { demarrerRedimension } from "@/lib/redimension";
import { Skeleton } from "@/components/shared/Skeleton";

/**
 * L'en-tête d'un volet de filtres : le titre, le nombre de filtres actifs, et
 * le bouton qui les retire tous. Partagé par PanneauFiltres et par les volets
 * propres aux pages d'analyse (IDE, Statistiques), qui avaient chacun sa copie.
 *
 * LE BOUTON EST UN MOT, « EFFACER », en petites capitales grises comme le
 * titre à sa gauche, bleu au survol (classe filtres-effacer). C'était une
 * pastille rouge marquée d'une croix : le rouge disait une suppression, la
 * croix la fermeture du volet, alors qu'il s'agit de revenir aux réglages
 * par défaut.
 *
 * Sa hauteur est fixée : le bouton de réinitialisation, qui n'apparaît qu'avec
 * un filtre actif, est plus haut que le titre, et l'en-tête aurait sauté
 * d'autant au premier filtre posé.
 */
export function EnteteFiltres({ nbFiltres = 0, aDesFiltres, onReinit }: {
  /** Le nombre de filtres actifs, lu dans une pastille à côté du titre. */
  nbFiltres?: number;
  aDesFiltres: boolean;
  onReinit: () => void;
}) {
  return (
    <div style={{ minHeight: 51, padding: "0 16px", borderBottom: "1px solid var(--bordure)",
      display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexShrink: 0 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--encre)", letterSpacing: "0.08em", textTransform: "uppercase" }}>Filtres</span>
        {nbFiltres > 0 && <ValeurEntete title={`${nbFiltres} filtre${nbFiltres > 1 ? "s" : ""} actif${nbFiltres > 1 ? "s" : ""}`}>{nbFiltres}</ValeurEntete>}
      </span>
      {aDesFiltres && <button onClick={onReinit} className="filtres-effacer"
        title="Réinitialiser tous les filtres" aria-label="Réinitialiser tous les filtres">Effacer</button>}
    </div>
  );
}

/** Ce que la colonne montre tant que les listes de ses filtres ne sont pas
 *  arrivées : deux rubriques esquissées – un titre, quelques lignes.
 *
 *  LES FILTRES ARRIVENT D'UN BLOC. Chaque rubrique s'affichait dès le premier
 *  rendu, vide, puis se remplissait quand sa liste arrivait : « Thématiques »
 *  apparaissait sous un « Pays hôte » sans pays, puis descendait de toute la
 *  hauteur de la liste une fois celle-ci là. Une seule bascule désormais, de
 *  l'esquisse à la colonne complète – et aucune en naviguant, les listes
 *  restant en mémoire d'une page à l'autre. */
export function AttenteFiltres() {
  const rubrique = (lignes: number, largeurs: number[]) => (
    <div style={{ marginBottom: 22 }}>
      <Skeleton w={110} h={11} r={4} style={{ marginBottom: 14 }} />
      {Array.from({ length: lignes }).map((_, i) => (
        <Skeleton key={i} h={12} r={4} style={{ width: `${largeurs[i % largeurs.length]}%`, margin: "0 8px 12px" }} />
      ))}
    </div>
  );
  return <div aria-hidden>{rubrique(5, [62, 48, 70, 54, 40])}{rubrique(6, [58, 72, 46, 66, 52, 60])}</div>;
}

/**
 * L'en-tête d'une période dans une colonne de filtres – LE dessin commun à
 * toutes les pages : le titre à gauche, la période retenue à droite, en bleu.
 * Le curseur vient dessous, seul : ni pastilles d'années sous le curseur, ni
 * compte d'années – la période se lit une fois, ici. Chaque page avait son
 * propre dessin (pastilles, compte, titre repliable) ; celui-ci est celui des
 * investissements projetés.
 *
 * `resume` absent – bornes pas encore connues : la droite reste vide plutôt
 * que d'afficher des années de repli.
 */
/** La valeur d'un en-tête de rubrique — « 1/4 », « 2 », « 2003 – 2026 » :
 *  un mot en gras, dans la couleur de la rubrique (bleu par défaut), SANS
 *  PASTILLE. Les comptes étaient des pastilles teintées, d'une rubrique à
 *  l'autre de tailles et de fonds différents ; ils prennent tous le dessin
 *  de la période, que voici, à droite de leur titre quand la ligne est libre. */
export function ValeurEntete({ children, couleur = "var(--bleu)", title }: {
  children: React.ReactNode; couleur?: string; title?: string;
}) {
  return (
    <span title={title} style={{ fontSize: 11, fontWeight: 700, color: couleur,
      fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{children}</span>
  );
}

export function EntetePeriode({ titre = "Période", resume, marginBottom = 8 }: {
  titre?: string; resume?: React.ReactNode; marginBottom?: number;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--gris)", textTransform: "uppercase", letterSpacing: "0.1em" }}>{titre}</span>
      {resume != null && <ValeurEntete>{resume}</ValeurEntete>}
    </div>
  );
}

/** Ce que dit l'en-tête d'une période : l'intervalle « 2003 – 2026 », ou, pour
 *  des années choisies une à une, l'année seule ou leur nombre. */
export function resumePeriode(debut: number, fin: number, annees?: readonly number[]): string {
  if (annees && annees.length) return annees.length === 1 ? String(annees[0]) : `${annees.length} années`;
  return `${debut} – ${fin}`;
}

/** La place du curseur de période tant que ses bornes ne sont pas connues : la
 *  piste seule, à la hauteur du curseur (16 px). */
export function PisteEnAttente() {
  return (
    <div aria-hidden style={{ height: 16, display: "flex", alignItems: "center" }}>
      <Skeleton h={4} r={999} />
    </div>
  );
}

export default function PanneauFiltres({ nbFiltres, aDesFiltres, onReinit,
  recherche, setRecherche, attente = false, children }: {
  nbFiltres: number;
  aDesFiltres: boolean;
  onReinit: () => void;
  recherche: string;
  setRecherche: (v: string) => void;
  /** Les listes des filtres ne sont pas encore arrivées (cf. AttenteFiltres). */
  attente?: boolean;
  children: React.ReactNode;
}) {
  const [largeur, setLargeur] = useState(280);
  const isResizing = useRef(false);
  const startResize = (e: React.MouseEvent) => demarrerRedimension(e, largeur, setLargeur, isResizing, 200, 520);

  return (
    <aside style={{ width: largeur, flexShrink: 0,
      background: "var(--carte)", borderRight: "1px solid var(--bordure-forte)",
      // La rangée qui le porte a la hauteur de la fenêtre : le panneau la
      // remplit et défile pour son propre compte. overscroll-behavior empêche
      // le défilement de se propager à la page quand on arrive en bout de
      // liste – c'est ce qui rend les deux zones vraiment indépendantes.
      height: "100%", overflowY: "auto", overscrollBehavior: "contain",
      display: "flex", flexDirection: "column" }}>
      <style>{`::-webkit-scrollbar-thumb{background:var(--fond-creux2)}::-webkit-scrollbar-thumb:hover{background:var(--fond-creux2)}`}</style>
      <div onMouseDown={startResize}
        style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 4, cursor: "col-resize", zIndex: 10,
          background: "transparent", transition: "background 0.15s" }}
        onMouseEnter={e => { e.currentTarget.style.background = "rgb(var(--bleu-rgb) / 0.5)"; }}
        onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }} />
      <EnteteFiltres nbFiltres={nbFiltres} aDesFiltres={aDesFiltres} onReinit={onReinit} />
      <div style={{ padding: 16, overflowY: "auto", flex: 1 }}>
        <div style={{ position: "relative", marginBottom: 18 }}>
          <Search size={13} style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", color: "var(--gris)" }} />
          <input value={recherche} onChange={e => setRecherche(e.target.value)} placeholder="Rechercher…" className="ds-champ"
            style={{ height: 36, paddingLeft: 30, paddingRight: 8, fontSize: 12 }} />
          {recherche && <button onClick={() => setRecherche("")} aria-label="Effacer la recherche"
            style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "none",
              border: "none", cursor: "pointer", padding: 0 }}><X size={11} style={{ color: "var(--gris)" }} /></button>}
        </div>
        {attente ? <AttenteFiltres /> : children}
      </div>
    </aside>
  );
}

/**
 * Compteur de résultats sous filtre – les trois pages n'en affichaient aucun :
 * après un filtrage, impossible de savoir combien la liste comptait d'entrées.
 */
/**
 * Props clavier d'une carte cliquable : Entrée et Espace équivalent au clic.
 *
 * `label` est vivement recommandé dès que la carte contient du texte : sans
 * lui, le nom accessible du role="button" est TOUT le contenu de la carte –
 * une carte d'événement s'annonce « Web Summit 7ème édition Date 30 juil.
 * Lieu Madrid Modifier Retirer ». Avec, elle s'annonce d'une phrase.
 */
export function carteCliquable(ouvrir: () => void, label?: string) {
  return {
    onClick: ouvrir,
    role: "button" as const,
    tabIndex: 0,
    ...(label ? { "aria-label": label } : {}),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ouvrir(); }
    },
  };
}
