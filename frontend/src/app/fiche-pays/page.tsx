"use client";

// Fiche Pays – page complète au format du rapport d'analyse : bandeau
// exécutif avec les deux sélecteurs de pays intégrés (on change les pays
// sans quitter la page), indicateurs comparés, contexte relationnel et
// échanges bilatéraux. Remplace l'ancienne fiche en modal.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useEchap } from "@/lib/useEchap";
import { useEtatUrl } from "@/lib/useEtatUrl";
import { ArrowRight, Landmark, Map as MapIcon, Package, Scale, Ship, TrendingUp,
         Users } from "lucide-react";
import GrapheMultiPays from "@/components/shared/GrapheMultiPays";
import { BoutonSuite } from "@/app/ide/partage";
import FdiSenegal, { Rubrique } from "./fdi-senegal";
import BandeauDocument from "@/components/shared/BandeauDocument";
import { Skeleton, SkeletonKPIs, SkeletonRows } from "@/components/shared/Skeleton";
import ErreurChargement from "@/components/shared/ErreurChargement";
import AccordVueModal from "@/components/shared/AccordVueModal";
import { ouvrirDocument, prechargerVisionneuse } from "@/components/shared/Visionneuse";
import { fmtUnite as fmt, fmtUSD, titreAvecTiret } from "@/lib/format";
import { drapeauEmoji } from "@/lib/drapeaux";
import { CLASSE_SANS_DRAPEAUX } from "@/lib/drapeauxPolice";
import DrapeauPays from "@/components/shared/DrapeauPays";

import { API_BASE as API } from "@/lib/api";
import { useDonnees } from "@/lib/donnees";

const BLEU = "var(--bleu)", ORANGE = "var(--orange)", ENCRE = "var(--encre)";
const COULEURS = [BLEU, ORANGE];
const TITRE_SEC: React.CSSProperties = { fontSize: 11, fontWeight: 800, color: BLEU, letterSpacing: "0.14em", textTransform: "uppercase", margin: "0 0 14px" };

type Pays = { id: number; nom: string; code_iso3: string; code_iso2?: string | null; continent: string; region_geo: string | null };

// La hauteur d'une carte d'indicateur remplie, et la rangée des sélecteurs
// avant que le duo soit connu : les attentes ont la taille de ce qu'elles
// annoncent, pour que le bandeau ne grandisse pas à l'arrivée des pays.
const HAUTEUR_KPI = 124;
// Le tableau en attente descend sous le bas de la fenêtre, comme le tableau
// rempli : avec dix lignes, le pied de page s'affichait, puis disparaissait
// sous le tableau à son arrivée.
const LIGNES_ATTENTE = 16;
const ATTENTE_OUTILS = (
  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
    <Skeleton w={190} h={36} r={6} />
    <Skeleton w={190} h={36} r={6} />
  </div>
);
type Indicateur = { code: string; libelle: string; unite: string; categorie: string };

// ── LES QUATRE LIGNES DE L'IDE ──────────────────────────────────────────────
// Flux et stock, entrant et sortant. Elles ne viennent pas du référentiel des
// indicateurs mais de la CNUCED, par un service à part : on les déclare donc
// ici, avec la catégorie qui les regroupe.
const CAT_IDE = "Investissements directs étrangers";
const IDE_LIGNES: Indicateur[] = [
  { code: "__ide_flux_entrant",  libelle: "Flux entrants",  unite: "USD", categorie: CAT_IDE },
  { code: "__ide_flux_sortant",  libelle: "Flux sortants",  unite: "USD", categorie: CAT_IDE },
  { code: "__ide_stock_entrant", libelle: "Stock entrant",  unite: "USD", categorie: CAT_IDE },
  { code: "__ide_stock_sortant", libelle: "Stock sortant",  unite: "USD", categorie: CAT_IDE },
];

// L'icône de chaque rubrique : un repère, pas une décoration. Une catégorie
// inconnue n'en a pas, et la rubrique reste lisible sans.
const ICONES_CAT: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  [CAT_IDE]: TrendingUp,
  "Démographie": Users,
  "Géographie": MapIcon,
  "Économie": Landmark,
  "Commerce extérieur": Ship,
};

type Cellule = { valeur: number | null; annee?: number } | null;

/** Les indicateurs dont on n'affiche pas l'année : ils ne varient pas. */
const SANS_ANNEE = new Set(["superficie"]);

/** Les indicateurs que la Fiche Pays n'affiche pas – ils restent sur la page
    Statistiques. La croissance du PIB est un taux d'une seule année, qui
    varie du simple au triple d'un millésime à l'autre (Mali 2020 : −1,2 %,
    2021 : +3,1 %) : placée à côté de grandeurs de stock, elle comparait deux
    conjonctures plutôt que deux pays. */
const EXCLUS_FICHE = new Set(["croissance_pib"]);

/** LE TABLEAU COMPARATIF – deux pays, ligne à ligne.

    IL NE DONNAIT QUE DEUX NOMBRES PAR LIGNE, et c'était au lecteur de faire la
    comparaison : 18,2 M hab. contre 68,4 M hab., 1,6 Md $ contre 43 Md $. Or la
    question qu'on pose à une fiche comparative n'est pas seulement
    « combien », c'est « qui mène, et de combien ». Chaque ligne porte donc :

      · LES DEUX VALEURS, chacune dans la teinte de son pays – bleu à gauche,
        orange à droite, comme les sélecteurs du bandeau –, celle qui mène en
        gras et teintée ;
      · UNE BARRE EN PAPILLON qui part du centre vers chaque pays : la plus
        longue est celle du plus grand, et l'écart se voit avant de se lire.

    PAS DE COLONNE D'ÉCART CHIFFRÉ, ni de sous-titre sous les libellés : la
    barre dit déjà la proportion, et chaque colonne de plus éloignait les deux
    valeurs l'une de l'autre. Le tableau se lit d'un balayage.

    LA BARRE NE S'AFFICHE QUE LÀ OÙ ELLE A UN SENS. Un taux de croissance, un
    flux d'IDE négatif (un désinvestissement) ou une balance déficitaire ne se
    rangent pas sur une barre de longueur : la ligne garde ses deux valeurs et
    rien d'autre. La règle est tirée des valeurs elles-mêmes, pas d'une liste
    d'indicateurs : un indicateur ajouté demain la suit sans qu'on y touche.

    LE VERT ET LE ROUGE DISPARAISSENT. L'ancienne version colorait en vert la
    plus grande population et en ROUGE les plus fortes importations – un
    jugement de valeur que le tableau n'a pas à porter : importer n'est pas une
    faute, et un comité lit d'abord qui est devant. La teinte dit maintenant QUI,
    pas si c'est bien. */
function TableauComparatif({ cols, cats, parCat, getCell }: {
  cols: any[]; cats: string[]; parCat: Record<string, Indicateur[]>;
  getCell: (cid: number, code: string) => Cellule;
}) {
  const [a, b] = cols;
  if (!a) return null;
  const teinte = (i: number) => COULEURS[i % 2];

  return (
    <div className="fp-comparatif">
      {/* LA LIGNE SE DÉCRIT PAR ZONES NOMMÉES, et non par numéros de colonne :
          c'est ce qui lui permet de se replier sur deux étages en petit écran
          sans toucher au balisage. Sur un téléphone, le libellé monte au-
          dessus, les deux valeurs se partagent la largeur, et la barre – qui
          ne tiendrait plus lisiblement – s'efface. */}
      <style>{`
        .fp-ligne { display: grid; align-items: center; column-gap: 18px;
          grid-template-columns: minmax(170px, 1.2fr) minmax(96px, 0.7fr) minmax(170px, 1.1fr) minmax(96px, 0.7fr);
          grid-template-areas: "lib a barre b"; }
        .fp-lib { grid-area: lib; } .fp-a { grid-area: a; } .fp-barre { grid-area: barre; display: flex; }
        .fp-b { grid-area: b; }
        @media (max-width: 860px) {
          .fp-ligne { column-gap: 12px; row-gap: 4px;
            grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
            grid-template-areas: "lib lib" "a b"; }
          .fp-barre { display: none; }
          .fp-entete .fp-lib { display: none; }
          .fp-entete { grid-template-areas: "a b"; }
        }
      `}</style>

      {/* EN-TÊTE : les deux pays sur les colonnes de leurs valeurs, chacun dans
          sa teinte – la même que ses barres et que son sélecteur. */}
      <div className="fp-ligne fp-entete" style={{ padding: "0 12px 12px", borderBottom: "2px solid var(--bleu-voile)" }}>
        <span className="fp-lib" style={{ fontSize: 9.5, fontWeight: 800, color: "var(--gris-fort)",
          textTransform: "uppercase", letterSpacing: "0.08em" }}>Indicateur</span>
        {[a, b].map((c, i) => c && (
          <span key={c.id} className={i === 0 ? "fp-a" : "fp-b"} style={{ display: "inline-flex",
            alignItems: "center", gap: 7, justifyContent: i === 0 ? "flex-end" : "flex-start",
            fontSize: 12.5, fontWeight: 800, color: teinte(i), minWidth: 0 }}>
            <Drapeau iso={c.code_iso2} nom={c.nom} taille={15} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.nom}</span>
          </span>
        ))}
      </div>

      {cats.map(cat => {
        const Icone = ICONES_CAT[cat];
        return (
          <section key={cat} style={{ marginTop: 18 }}>
            {/* LA RUBRIQUE A SON PROPRE BANDEAU, et non plus une ligne de
                tableau déguisée en titre : l'icône la repère, le filet la
                sépare de la précédente. */}
            <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "0 12px 8px" }}>
              {Icone && (
                <span style={{ display: "inline-flex", width: 24, height: 24, borderRadius: 6,
                  alignItems: "center", justifyContent: "center", background: "var(--bleu-voile)",
                  color: "var(--bleu)", flexShrink: 0 }}>
                  <Icone size={13} strokeWidth={2.2} />
                </span>
              )}
              <span style={{ fontSize: 10.5, fontWeight: 800, color: "var(--bleu)",
                letterSpacing: "0.12em", textTransform: "uppercase" }}>{cat}</span>
              <span style={{ flex: 1, height: 1, background: "var(--filet)", marginLeft: 6 }} />
            </div>

            {parCat[cat].map((ind, ri) => {
              const ca = getCell(a.id, ind.code), cb = b ? getCell(b.id, ind.code) : null;
              const va = ca?.valeur ?? null, vb = cb?.valeur ?? null;
              const deux = va !== null && vb !== null;
              const taux = ind.unite === "%";
              // Une barre de LONGUEUR suppose deux grandeurs positives d'une
              // même nature : ni un taux, ni une valeur négative.
              const comparable = deux && !taux && va >= 0 && vb >= 0 && (va > 0 || vb > 0);
              const max = comparable ? Math.max(va, vb) : 0;
              const mene = deux && va !== vb ? (va > vb ? 0 : 1) : null;
              const valeur = (v: number | null, c: Cellule, i: number) => (
                <span className={i === 0 ? "fp-a" : "fp-b"} style={{ display: "flex", flexDirection: "column",
                  alignItems: i === 0 ? "flex-end" : "flex-start", minWidth: 0 }}>
                  <span className="ds-donnee" style={{ fontSize: 13.5, fontVariantNumeric: "tabular-nums",
                    fontWeight: mene === i ? 800 : 600,
                    color: v === null ? "var(--gris)" : mene === i ? teinte(i) : ENCRE }}>
                    {fmt(v, ind.unite, ind.code)}
                  </span>
                  {/* PAS DE MILLÉSIME POUR UNE GRANDEUR QUI NE BOUGE PAS. La
                      superficie d'un pays n'a pas d'« année » : l'écrire sous
                      196 722 km² laissait croire qu'elle changerait l'an
                      prochain. */}
                  {c?.annee && !SANS_ANNEE.has(ind.code) && <span style={{ fontSize: 9.5, color: "var(--gris)",
                    fontVariantNumeric: "tabular-nums" }}>{c.annee}</span>}
                </span>
              );
              return (
                <div key={ind.code} className="fp-ligne" style={{ padding: "9px 12px",
                  borderRadius: 6, background: ri % 2 ? "var(--zebre)" : "transparent" }}>
                  <span className="fp-lib" style={{ minWidth: 0, fontSize: 12.5, fontWeight: 650, color: ENCRE }}>
                    {ind.libelle}
                  </span>
                  {valeur(va, ca, 0)}
                  {/* LE PAPILLON : deux barres qui partent du centre, chacune
                      mesurée au plus grand des deux. Rien quand la ligne ne
                      s'y prête pas – la place reste, pour que les colonnes ne
                      bougent pas d'une ligne à l'autre. */}
                  <span className="fp-barre" style={{ alignItems: "center", gap: 3, height: 10 }}>
                    {comparable && [va, vb].map((v, i) => (
                      <span key={i} style={{ flex: 1, height: 8, display: "flex",
                        justifyContent: i === 0 ? "flex-end" : "flex-start",
                        background: "rgb(var(--encre-rgb) / 0.05)",
                        borderRadius: i === 0 ? "999px 2px 2px 999px" : "2px 999px 999px 2px" }}>
                        <span style={{ width: `${Math.max(v / max * 100, v > 0 ? 2 : 0)}%`, height: "100%",
                          background: teinte(i), opacity: mene === i ? 1 : 0.45,
                          borderRadius: i === 0 ? "999px 2px 2px 999px" : "2px 999px 999px 2px",
                          transition: "width .5s ease" }} />
                      </span>
                    ))}
                  </span>
                  {valeur(vb, cb, 1)}
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

const pct1 = (v: number) => `${(v * 100).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;

const RESSOURCES_VISIBLES = 6;

/** CE QU'UN PAYS VEND À L'AUTRE – une colonne par sens.

    LA BARRE EST LINÉAIRE, en part du total du sens. L'ancienne version la
    tirait à la racine carrée du premier poste : un produit qui pesait 4 % de
    l'échange s'y dessinait au cinquième de la largeur, et l'œil lisait un
    poids que le chiffre démentait. Ici la longueur EST la part affichée.
    Rien sous la barre : produit, montant, part – la ligne se lit d'un coup. */
function ColonneRessources({ de, vers, col, total, res }: {
  de: any; vers: any; col: string; total: number; res: any[];
}) {
  const [tout, setTout] = useState(false);
  const liste = res || [];
  const vues = tout ? liste : liste.slice(0, RESSOURCES_VISIBLES);
  return (
    <div style={{ minWidth: 0, border: "1px solid var(--filet)", borderRadius: 6, overflow: "hidden" }}>
      <div style={{ padding: "13px 16px", borderBottom: "1px solid var(--filet)",
        background: `color-mix(in srgb, ${col} 5%, transparent)` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 800, color: ENCRE, minWidth: 0 }}>
          <Drapeau iso={de.code_iso2} nom={de.nom} taille={14} />
          <span style={{ color: col, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{de.nom}</span>
          <ArrowRight size={12} style={{ color: "var(--gris)", flexShrink: 0 }} />
          <Drapeau iso={vers.code_iso2} nom={vers.nom} taille={14} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{vers.nom}</span>
          <span className="ds-donnee" style={{ marginLeft: "auto", color: col, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtUSD(total)}</span>
        </div>
      </div>
      {liste.length === 0 ? (
        <p style={{ margin: 0, padding: "18px 16px", fontSize: 11.5, color: "var(--gris)" }}>Aucun échange enregistré dans ce sens.</p>
      ) : (
        <div style={{ padding: "12px 16px 14px", display: "grid", gap: 13 }}>
          {vues.map((r: any) => {
            const part = total > 0 ? r.valeur / total : 0;
            return (
              <div key={r.ressource} style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 5 }}>
                  <span title={r.ressource} style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: ENCRE,
                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.ressource}</span>
                  <span className="ds-donnee" style={{ fontSize: 12, fontWeight: 700, color: ENCRE, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtUSD(r.valeur)}</span>
                  <span style={{ width: 48, textAlign: "right", fontSize: 11, fontWeight: 700, color: col, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{pct1(part)}</span>
                </div>
                <div style={{ height: 6, background: "rgb(var(--encre-rgb) / 0.05)", borderRadius: 6, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${Math.max(part * 100, 1)}%`, background: col, borderRadius: 6, transition: "width .5s ease" }} />
                </div>
              </div>
            );
          })}
          <BoutonSuite reste={liste.length - RESSOURCES_VISIBLES} tout={tout} onBasculer={() => setTout(t => !t)} />
        </div>
      )}
    </div>
  );
}

/** LES ÉCHANGES BILATÉRAUX – trois temps, du plus synthétique au plus fin.

    1. LE FACE-À-FACE. Les deux sens en vis-à-vis, chacun dans la teinte de
       son pays, et la balance AU MILIEU, là où elle se lit comme le solde des
       deux. Elle fermait la section, sous deux longues listes : la conclusion
       venait après le détail. Pas de barre de répartition dessous : les deux
       montants et la balance disent déjà qui vend à qui.
    2. LA TRAJECTOIRE. Le service ne rendait qu'un cumul ; or 12 Md $ sur dix
       ans ne disent pas si la relation croît ou s'éteint. Deux courbes par
       année, SUR UNE MÊME ÉCHELLE (pas de double axe : les deux sens sont la
       même grandeur, et deux axes feraient se croiser des courbes d'ordres de
       grandeur différents).
    3. LA COMPOSITION. Les deux sens côte à côte au lieu d'empilés : on compare
       ce que chacun vend à l'autre sans faire défiler. */
function EchangesBilateraux({ a, b, bilat, periode }: { a: any; b: any; bilat: any; periode: string }) {
  const ab = bilat.a_vers_b || 0, ba = bilat.b_vers_a || 0;
  const diff = ab - ba;
  const gagnant = diff >= 0 ? a : b, perdant = diff >= 0 ? b : a;
  const colG = diff >= 0 ? BLEU : ORANGE;
  const serie = (bilat.par_annee || []) as { annee: number; a_vers_b: number; b_vers_a: number }[];

  const Sens = ({ de, vers, col, val, dep, droite }: any) => (
    <div className="fp-bi-sens" style={{ minWidth: 0, textAlign: droite ? "right" : "left" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: droite ? "flex-end" : "flex-start",
        fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--gris-fort)" }}>
        <span style={{ width: 8, height: 8, borderRadius: 6, background: col, flexShrink: 0 }} />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{de.nom}</span>
        <ArrowRight size={11} style={{ flexShrink: 0 }} />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{vers.nom}</span>
      </div>
      <div className="ds-donnee fp-bi-montant" style={{ fontSize: "1.75rem", fontWeight: 800, color: col, lineHeight: 1.1, margin: "8px 0 4px",
        fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtUSD(val)}</div>
      <div style={{ fontSize: 11, color: "var(--gris)" }}>
        {dep != null && dep > 0
          ? <>soit <strong style={{ color: "var(--gris-fort)" }}>{pct1(dep)}</strong> des importations de {vers.nom}</>
          : <>exportés vers {vers.nom}</>}
      </div>
    </div>
  );

  return (
    <div className="ds-carte" style={{ marginTop: 18, padding: "22px 26px 24px" }}>
      <style>{`
        .fp-bi-tete { display: grid; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); align-items: center; gap: 22px; }
        .fp-bi-cols { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 16px; }
        @media (max-width: 760px) {
          .fp-bi-tete { grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 16px; }
          .fp-bi-balance { grid-column: 1 / -1; order: 3; }
          .fp-bi-cols { grid-template-columns: minmax(0,1fr); }
          .fp-bi-montant { font-size: 1.3rem !important; }
        }
      `}</style>
      <p style={TITRE_SEC}>Échanges bilatéraux{periode ? <span style={{ color: "var(--gris)", letterSpacing: "0.06em" }}> · {periode}</span> : ""}</p>

      {/* 1 · Face-à-face */}
      <div className="fp-bi-tete">
        <Sens de={a} vers={b} col={BLEU} val={ab} dep={bilat.a_vers_b_dependance} />
        <div className="fp-bi-balance" style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center",
          padding: "12px 20px", borderRadius: 6, minWidth: 190,
          // NEUTRE, comme l'encadré de définition des signaux : fond gris
          // clair, filet discret. La teinte reste au MONTANT et au pays qui
          // en profite – c'est là qu'elle dit quelque chose ; un cadre bleu
          // autour d'un solde orange mêlait deux pays dans la même carte.
          background: "var(--carte-douce)", border: "1px solid var(--bordure)" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 9.5, fontWeight: 800, color: "var(--gris-fort)",
            letterSpacing: "0.12em", textTransform: "uppercase" }}>
            <Scale size={13} /> Balance
          </span>
          {diff === 0 ? (
            <span style={{ fontSize: 15, fontWeight: 800, color: ENCRE, marginTop: 6 }}>Équilibrée</span>
          ) : (
            <>
              <span className="ds-donnee" style={{ fontSize: 19, fontWeight: 800, color: colG, marginTop: 5,
                fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>+{fmtUSD(Math.abs(diff))}</span>
              <span style={{ fontSize: 10.5, color: "var(--gris)", marginTop: 3, lineHeight: 1.35 }}>
                en faveur de <strong style={{ color: colG }}>{gagnant.nom}</strong><br />déficit pour {perdant.nom}
              </span>
            </>
          )}
        </div>
        <Sens de={b} vers={a} col={ORANGE} val={ba} dep={bilat.b_vers_a_dependance} droite />
      </div>

      {/* 2 · Trajectoire – seulement si l'on a au moins deux années */}
      {serie.length >= 2 && (
        <>
          <Rubrique Icone={TrendingUp} titre="Évolution annuelle">
            {[{ p: a, v: b, c: BLEU }, { p: b, v: a, c: ORANGE }].map(l => (
              <span key={l.p.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 600, color: "var(--gris-fort)" }}>
                <span style={{ width: 14, height: 3, borderRadius: 2, background: l.c }} />
                {l.p.nom} → {l.v.nom}
              </span>
            ))}
          </Rubrique>
          <GrapheMultiPays height={250} fmt={v => fmtUSD(v)}
            series={[
              { nom: `${a.nom} → ${b.nom}`, couleur: BLEU, data: serie.map(s => ({ annee: s.annee, valeur: s.a_vers_b })) },
              { nom: `${b.nom} → ${a.nom}`, couleur: ORANGE, data: serie.map(s => ({ annee: s.annee, valeur: s.b_vers_a })) },
            ]} />
        </>
      )}

      {/* 3 · Composition */}
      {((bilat.a_vers_b_ressources || []).length > 0 || (bilat.b_vers_a_ressources || []).length > 0) && (
        <>
          <Rubrique Icone={Package} titre="Composition des échanges" />
          <div className="fp-bi-cols">
            <ColonneRessources de={a} vers={b} col={BLEU} total={ab} res={bilat.a_vers_b_ressources} />
            <ColonneRessources de={b} vers={a} col={ORANGE} total={ba} res={bilat.b_vers_a_ressources} />
          </div>
        </>
      )}
    </div>
  );
}

/** LE DUO, ÉCRIT « Sénégal – France » : le tiret demi-cadratin du PDF de la
    fiche et des cartes d'accords, à la place du « × ». L'espace qui précède
    le tiret est insécable : une ligne ne commence jamais par lui. */
const duoDe = (a: string, b: string) => `${a}\u00a0– ${b}`;

/** LA FICHE EN PDF – le document à emporter en mission, composé par le
    serveur aux couleurs de la charte de l'APIX (couverture, synthèse,
    indicateurs, échanges, investissements). Les mêmes données que la page,
    arrondies de la même façon.

    IL S'OUVRE D'ABORD EN APERÇU, dans la visionneuse des documents de la
    plateforme – celle des traités : on le feuillette avant de l'emporter, et
    l'on ne télécharge pas pour découvrir ce qu'on a téléchargé. Le serveur le
    compose à l'ouverture, en une à deux secondes, et la visionneuse en dit
    l'attente. « Télécharger » enregistre ensuite les octets déjà reçus, sous
    le nom des deux pays, sans faire recomposer le document.

    pdf.js, que la visionneuse charge à sa première ouverture, part dès le
    survol du bouton : le clic n'attend plus que le document. */
function BoutonPdf({ ids, nomA, nomB }: { ids: [number, number] | null; nomA: string; nomB: string }) {
  const ouvrir = () => {
    if (!ids) return;
    ouvrirDocument({
      url: `${API}/documents/fiche-pays?pays=${ids.join(",")}`,
      titre: `Fiche pays ${nomA} - ${nomB}`,
      contexte: duoDe(nomA, nomB),
    });
  };
  return (
    <button type="button" onClick={ouvrir} disabled={!ids}
      onPointerEnter={prechargerVisionneuse} onFocus={prechargerVisionneuse}
      title={`Fiche pays ${duoDe(nomA, nomB)}, en PDF`}
      className="ds-bouton ds-bouton--primaire" style={{ minWidth: 172, justifyContent: "center" }}>
      Télécharger le PDF
    </button>
  );
}

const CONT_ORDER = ["Afrique", "Amérique", "Asie", "Europe", "Océanie", "Autre"];

// Le composant partagé rend le globe pour les lignes sans code ISO ; ici on
// n'affiche rien du tout (sansIso="rien"), une fiche pays sans drapeau se
// passant d'ornement.
const Drapeau = ({ iso, nom, taille = 17 }: { iso?: string | null; nom: string; taille?: number }) => (
  <DrapeauPays iso={iso} nom={nom} taille={taille} sansIso="rien" />
);

/** Le sélecteur du pays comparé au Sénégal.

    LA VALEUR S'AFFICHE COMME L'ÉTIQUETTE DU SÉNÉGAL, À CÔTÉ : drapeau, écart de
    8 px, nom. Une liste native n'affiche que le texte de l'option choisie, et
    les espaces d'une option se replient : le drapeau y était collé au nom.
    La liste native reste dessous, transparente et de la taille du champ –
    c'est elle qu'on clique, qu'on parcourt au clavier et que lisent les
    lecteurs d'écran –, et son anneau de focus, celui des champs du site,
    passe au champ qui la porte. */
/** Vrai si le système dessine lui-même les drapeaux emoji (voir
    lib/drapeauxPolice). Une liste native est dessinée par le système, sans les
    polices du site : là où il n'a pas de drapeaux (Windows), ses options n'en
    portent pas – deux lettres devant chaque nom passeraient pour une panne.
    Vrai au rendu serveur, corrigé dès l'hydratation. */
const sansAbonnement = () => () => {};
function useDrapeauxDuSysteme() {
  return useSyncExternalStore(sansAbonnement,
    () => !document.documentElement.classList.contains(CLASSE_SANS_DRAPEAUX),
    () => true);
}

function SelectPays({ valeur, pays, exclure, onChange }: {
  valeur: number | null; pays: Pays[]; exclure: number | null; onChange: (id: number) => void;
}) {
  const drapeauxSysteme = useDrapeauxDuSysteme();
  const parContinent = useMemo(() => {
    const g: Record<string, Pays[]> = {};
    pays.forEach(p => { (g[p.continent || "Autre"] ||= []).push(p); });
    Object.values(g).forEach(l => l.sort((a, b) => a.nom.localeCompare(b.nom, "fr")));
    return g;
  }, [pays]);
  const [focus, setFocus] = useState(false);
  const choisi = pays.find(p => p.id === valeur);
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 8, height: 36,
      minWidth: 170, maxWidth: 240, padding: "0 34px 0 12px", borderRadius: 6, boxSizing: "border-box",
      background: `var(--carte) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E") no-repeat right 10px center / 16px`,
      border: `1px solid ${focus ? "var(--bleu)" : "var(--bordure-forte)"}`,
      boxShadow: focus ? "0 0 0 3px rgb(var(--bleu-rgb) / 0.14)" : "none",
      color: "var(--encre)", fontSize: 13, fontWeight: 600, fontFamily: "var(--font-google-sans)" }}>
      {choisi && <Drapeau iso={choisi.code_iso2} nom={choisi.nom} taille={15} />}
      <span aria-hidden style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {choisi?.nom ?? ""}
      </span>
      <select value={valeur ?? ""} onChange={e => onChange(Number(e.target.value))}
        aria-label="Pays comparé au Sénégal"
        onFocus={e => setFocus(e.currentTarget.matches(":focus-visible"))} onBlur={() => setFocus(false)}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer",
          appearance: "none", border: "none", margin: 0, fontSize: 13, fontFamily: "var(--font-google-sans)" }}>
        {[...Object.keys(parContinent)].sort((a, b) => {
          const ia = CONT_ORDER.indexOf(a), ib = CONT_ORDER.indexOf(b);
          if (ia === -1 && ib === -1) return a.localeCompare(b, "fr");
          if (ia === -1) return 1; if (ib === -1) return -1; return ia - ib;
        }).map(cont => (
          <optgroup key={cont} label={cont} style={{ color: "var(--encre)" }}>
            {parContinent[cont].map(p => {
              const emoji = drapeauxSysteme ? drapeauEmoji(p.code_iso2) : null;
              return (
                <option key={p.id} value={p.id} disabled={p.id === exclure} style={{ color: "var(--encre)" }}>
                  {emoji ? `${emoji}\u00a0\u00a0${p.nom}` : p.nom}
                </option>
              );
            })}
          </optgroup>
        ))}
      </select>
    </span>
  );
}

/** LE SÉNÉGAL, À LA PLACE DU PREMIER SÉLECTEUR : une étiquette, pas une liste.
    Même hauteur et mêmes coins que le sélecteur voisin, pour que la ligne
    reste d'un seul tenant ; fond adouci, filet plus léger et pas de chevron,
    pour qu'on ne cherche pas à l'ouvrir. Le drapeau est celui du tableau, en
    image, et non l'émoji des listes – qui ne s'affiche pas partout. */
function PaysFixe({ pays }: { pays?: Pays }) {
  if (!pays) return null;
  return (
    <span title="La fiche pays compare toujours le Sénégal à un autre pays"
      style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 36, padding: "0 14px 0 12px",
        borderRadius: 6, border: "1px solid var(--bordure)", background: "var(--carte-douce)",
        color: "var(--encre)", fontSize: 13, fontWeight: 600, fontFamily: "var(--font-google-sans)",
        whiteSpace: "nowrap", boxSizing: "border-box" }}>
      <Drapeau iso={pays.code_iso2} nom={pays.nom} taille={15} />
      {pays.nom}
    </span>
  );
}

/** Le libellé d'un accord : « TBI · Sénégal – France » – le type, puis les
    parties dans l'ordre de la fiche ; un accord international garde son titre. */
type AccordLie = { id: number; titre?: string | null; reference?: string | null; type_accord?: string | null; date_signature?: string | null };
const estTbi = (ac: AccordLie) => (ac.type_accord || "tbi") === "tbi";
const titreAccord = (ac: AccordLie) => {
  const annee = ac.date_signature ? ac.date_signature.slice(0, 4) : null;
  return [ac.titre ? titreAvecTiret(ac.titre) : null, ac.reference, annee ? `signé en ${annee}` : null].filter(Boolean).join(" · ");
};

/** Les accords signés entre les deux pays, sur la ligne des sélecteurs.
 *
 *  ILS TIENNENT SUR UNE LIGNE, TOUJOURS. Ils arrivent après les sélecteurs
 *  (c'est une autre requête), un bouton bordé par accord : dès qu'un duo en
 *  comptait plus de deux ou trois, ils passaient sur deux, trois lignes, le
 *  bandeau grandissait d'autant et toute la fiche – indicateurs, tableau –
 *  descendait sous les yeux du lecteur. Les deux premiers s'affichent, un nom
 *  trop long se coupe proprement, et le reste se déplie sous « +N ». Au clic,
 *  la fiche de l'accord, comme sur la page Accords. */
const ACCORDS_VISIBLES = 2;
function AccordsBandeau({ accords, duo, onOuvrir }: {
  accords: AccordLie[]; duo: string; onOuvrir: (ac: AccordLie) => void;
}) {
  const [deplie, setDeplie] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fermer = useCallback(() => setDeplie(false), []);
  useEchap(deplie, fermer);
  useEffect(() => {
    if (!deplie) return;
    const dehors = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setDeplie(false); };
    document.addEventListener("mousedown", dehors);
    return () => document.removeEventListener("mousedown", dehors);
  }, [deplie]);
  if (!accords.length) return null;

  const visibles = accords.slice(0, ACCORDS_VISIBLES), autres = accords.slice(ACCORDS_VISIBLES);
  const icone = <span className="material-symbols-outlined" aria-hidden style={{ fontSize: 18, flexShrink: 0, color: "var(--bleu)", fontVariationSettings: "'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 20" }}>signature</span>;
  const libelle = (ac: AccordLie) => <>
    <span style={{ fontWeight: 800, letterSpacing: "0.04em", color: "var(--bleu)", flexShrink: 0 }}>{estTbi(ac) ? "TBI" : "Traité"}</span>
    <span style={{ color: "var(--gris)", flexShrink: 0 }}>·</span>
    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{estTbi(ac) ? duo : titreAvecTiret(ac.titre)}</span>
  </>;
  return (
    // « 1 1 260px » : la ligne des sélecteurs tant qu'il reste 260 px à leur
    // droite ; en dessous seulement sur un écran étroit.
    <div style={{ flex: "1 1 260px", minWidth: 0, marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
      {visibles.map(ac => (
        <button key={ac.id} onClick={() => onOuvrir(ac)} title={titreAccord(ac)}
          className="ds-bouton ds-bouton--secondaire" style={{ height: 36, fontSize: 13, minWidth: 0, flexShrink: 1 }}>
          {icone}{libelle(ac)}
        </button>
      ))}
      {autres.length > 0 && (
        <div ref={ref} style={{ position: "relative", flexShrink: 0 }}>
          <button onClick={() => setDeplie(o => !o)} aria-expanded={deplie} aria-haspopup="menu"
            title={`${autres.length} autre${autres.length > 1 ? "s" : ""} accord${autres.length > 1 ? "s" : ""}`}
            className="ds-bouton ds-bouton--secondaire" style={{ height: 36, fontSize: 13, padding: "0 12px", fontWeight: 800, color: "var(--bleu)" }}>
            +{autres.length}
          </button>
          {deplie && (
            <div role="menu" style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, zIndex: 60, width: 380, maxWidth: "calc(100vw - 48px)",
              border: "1px solid var(--filet-carte)", borderRadius: 6, background: "var(--carte)", boxShadow: "var(--ombre-2)", padding: 6,
              maxHeight: 320, overflowY: "auto" }}>
              {autres.map(ac => (
                <button key={ac.id} role="menuitem" onClick={() => { setDeplie(false); onOuvrir(ac); }} title={titreAccord(ac)}
                  style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "9px 10px", borderRadius: 6, border: "none",
                    background: "transparent", cursor: "pointer", textAlign: "left", fontSize: 13, fontWeight: 600, color: "var(--encre)", fontFamily: "inherit" }}
                  onMouseEnter={e => { e.currentTarget.style.background = "var(--fond-creux)"; }}
                  onMouseLeave={e => { e.currentTarget.style.background = "transparent"; }}>
                  {icone}{libelle(ac)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ContenuFichePays() {
  // Le duo de pays vit dans l'adresse (« ?pays=157,64 », le Sénégal d'abord) :
  // F5 et lien partagé rouvrent le même, et le sélecteur du menu peut en
  // ouvrir un autre sans quitter la page.
  const [brut, setBrut] = useEtatUrl<string>("pays", "");
  const [accordOuvert, setAccordOuvert] = useState<any>(null);

  // Toute la fiche vient du cache React Query, clé = le duo de pays : revenir
  // sur une comparaison déjà vue raffiche sans squelette. `garder` maintient le
  // tableau pendant qu'un nouveau duo charge.
  const qPays = useDonnees<Pays[]>(`${API}/statistiques/pays`);
  const pays = useMemo(() => qPays.data ?? [], [qPays.data]);
  const errPays = qPays.isError;

  const senId = useMemo(() => pays.find(p => p.code_iso3 === "SEN")?.id ?? null, [pays]);
  // LE DUO SE DÉDUIT de l'adresse et de la liste des pays, pendant le rendu.
  // Un effet le posait après l'affichage : même liste en mémoire, la fiche
  // s'ouvrait une image sur son squelette avant de demander ses données.
  //
  // LE SÉNÉGAL D'ABORD, TOUJOURS. Une fiche pays compare le Sénégal à un autre
  // pays, et à rien d'autre : le premier ne se choisit pas. Le partenaire est
  // le premier pays de l'adresse qui n'est pas le Sénégal – « ?pays=157,64 »
  // comme « ?pays=64,157 » –, à défaut le premier de la liste. Une adresse
  // d'avant qui comparait deux autres pays garde le premier des deux.
  const ids = useMemo<[number, number] | null>(() => {
    if (!pays.length) return null;
    const sen = pays.find(p => p.code_iso3 === "SEN")?.id ?? pays[0].id;
    const lus = brut.split(",").map(Number).filter(n => pays.some(p => p.id === n));
    const autre = lus.find(n => n !== sen) ?? pays.find(p => p.id !== sen)?.id ?? sen;
    return [sen, autre];
  }, [brut, pays]);
  // L'adresse est remise au propre quand elle ne dit pas exactement le duo
  // affiché (pas de pays, un seul, un identifiant inconnu).
  const cleIds = ids ? ids.join(",") : null;
  useEffect(() => { if (cleIds && cleIds !== brut) setBrut(cleIds); }, [cleIds, brut, setBrut]);

  const qData = useDonnees<any>(ids ? `${API}/statistiques/comparaison?pays=${ids.join(",")}` : null, { garder: true });
  const data = ids ? qData.data ?? null : null;
  const errData = qData.isError;
  const qIdeFlux = useDonnees<any>(ids ? `${API}/statistiques/ide_flux?pays=${ids.join(",")}` : null, { garder: true });
  const ideFlux = ids ? (qIdeFlux.data ?? (qIdeFlux.isError ? {} : null)) : null;
  // LE STOCK À CÔTÉ DU FLUX. Le service savait le rendre depuis toujours
  // (`?indicateur=stock`), rien ne le demandait. Or les deux ne disent pas la
  // même chose : le flux est ce qui est entré CETTE ANNÉE – il peut être
  // négatif, et varie du simple au décuple d'un millésime à l'autre –, le
  // stock est tout ce qui a été accumulé. Comparer deux pays sur le seul flux,
  // c'est comparer deux années ; sur le stock, deux histoires.
  const qIdeStock = useDonnees<any>(ids ? `${API}/statistiques/ide_flux?pays=${ids.join(",")}&indicateur=stock` : null, { garder: true });
  const ideStock = ids ? (qIdeStock.data ?? (qIdeStock.isError ? {} : null)) : null;
  const qBilat = useDonnees<any>(ids ? `${API}/statistiques/commerce/bilateral?pays_a=${ids[0]}&pays_b=${ids[1]}` : null, { garder: true });
  const bilat = ids ? qBilat.data ?? null : null;
  const autreId = ids && senId !== null && ids.includes(senId) ? ids.find(i => i !== senId) ?? null : null;
  // fDi Markets : seulement pour une fiche « Sénégal × X » – voir fdi-senegal.
  const qFdi = useDonnees<any>(autreId != null ? `${API}/fdi/public/fiche-pays?partenaire_id=${autreId}` : null, { garder: true });
  const fdi = autreId != null ? qFdi.data ?? null : null;

  const cols = data?.pays || [];
  // L'IDE OUVRE LE TABLEAU. C'est la matière de la plateforme – une agence de
  // promotion des investissements compare d'abord ce que deux pays attirent –,
  // et il fermait la liste, sous la superficie et la balance des services.
  const inds: Indicateur[] = [
    ...IDE_LIGNES,
    ...(data?.indicateurs || []).filter((i: Indicateur) => !EXCLUS_FICHE.has(i.code)),
  ];
  const cats: string[] = [];
  const parCat: Record<string, Indicateur[]> = {};
  inds.forEach(ind => { const c = ind.categorie || "Autres"; if (!parCat[c]) { parCat[c] = []; cats.push(c); } parCat[c].push(ind); });
  const getCell = (cid: number, code: string): { valeur: number | null; annee?: number } | null => {
    const k = String(cid);
    if (code === "__ide_flux_entrant")  return ideFlux?.[k]?.entrant || null;
    if (code === "__ide_flux_sortant")  return ideFlux?.[k]?.sortant || null;
    if (code === "__ide_stock_entrant") return ideStock?.[k]?.entrant || null;
    if (code === "__ide_stock_sortant") return ideStock?.[k]?.sortant || null;
    return data?.valeurs?.[k]?.[code] || null;
  };

  const nomDe = (id: number | null) => pays.find(p => p.id === id)?.nom ?? "";
  const accs = bilat?.accords || [];
  const totalBilat = (bilat?.a_vers_b || 0) + (bilat?.b_vers_a || 0);
  const periodeBilat = bilat?.annee_min ? `${bilat.annee_min}–${bilat.annee_max}` : "";

  // TROIS KPI TIRÉS DE FDI MARKETS – les projets et les signaux du partenaire,
  // les mêmes que les tableaux juste en dessous : chaque chiffre du haut se
  // retrouve ligne à ligne dans la section. Hors d'une fiche « Sénégal × X », il n'y a
  // pas de relevé à lire, et la carte le dit au lieu d'afficher un zéro.
  const projetsFdi: any[] = fdi?.projets || [];
  const somme = (cle: string) => projetsFdi.reduce((t, p) => t + (p[cle] ?? 0), 0);
  const capexFdi = somme("capex_musd"), emploisFdi = somme("emplois");
  // `null` : la valeur arrive – la carte montre alors une attente à sa place.
  // Elle affichait « … » ou « – », deux textes provisoires que la valeur
  // remplaçait ensuite.
  const attente: string | null = autreId === null || qFdi.isError ? "–" : null;
  const kpis = [
    { l: "Mont. des investissements",
      txt: fdi ? (capexFdi > 0 ? fmtUSD(capexFdi * 1e6) : "–") : attente,
      note: autreId !== null ? `${nomDe(autreId)} → Sénégal` : "réservé aux fiches incluant le Sénégal" },
    // Les accords ont quitté les KPI pour le bandeau (une pastille par accord).
    { l: "Signaux d'investissement",
      txt: fdi ? (fdi.signaux?.length ? `${fdi.signaux.length.toLocaleString("fr-FR")}*` : "–") : attente,
      note: autreId !== null ? "* vers l'Afrique, l'Af. de l'ouest ou le Sénégal" : "réservé aux fiches incluant le Sénégal" },
    { l: "Emplois créés",
      txt: fdi ? (emploisFdi > 0 ? Math.round(emploisFdi).toLocaleString("fr-FR") : "–") : attente,
      // La même portée que le montant : les projets du partenaire au Sénégal.
      // La note « * Estimation du fDi Markets » est retirée, à la demande.
      note: autreId !== null ? `${nomDe(autreId)} → Sénégal` : "réservé aux fiches incluant le Sénégal" },
    { l: "Échanges bilatéraux", txt: bilat ? (totalBilat > 0 ? fmtUSD(totalBilat) : "–") : qBilat.isError ? "–" : null,
      note: periodeBilat ? `cumul ${periodeBilat}` : "cumul des flux connus" },
  ];

  const a = cols[0], b = cols[1];

  return (
    <div style={{ fontFamily: "var(--font-google-sans)", background: "var(--ds-fond, var(--champ))", minHeight: "100vh" }}>
      {/* ── Bandeau exécutif : la ligne de tête des autres pages (logo de
           l'APIX, le duo de pays en titre, commandes), à la largeur du corps.
           Dessous, LA LIGNE DES SÉLECTEURS : les deux pays à gauche, leurs
           accords à droite. En petit écran, les accords passent à la ligne. ── */}
      <BandeauDocument largeur={1240}
        titre={ids ? duoDe(nomDe(ids[0]), nomDe(ids[1])) : "Fiche Pays"}
        sousTitre="Analyse comparative · Indicateurs économiques · Échanges bilatéraux"
        actions={<BoutonPdf ids={ids} nomA={ids ? nomDe(ids[0]) : ""} nomB={ids ? nomDe(ids[1]) : ""} />}
        outils={ids && pays.length > 0 ? <>
          {/* LE SÉNÉGAL EST FIXE, LE PARTENAIRE SE CHOISIT. Les deux pays
              avaient chacun leur liste ; une fiche pays compare pourtant le
              Sénégal à un autre pays, jamais deux autres pays entre eux. Le
              premier n'est donc plus une liste mais une étiquette – même
              hauteur, même pastille bleue qui le désigne dans le tableau –,
              sur un fond adouci et sans chevron : elle se lit comme une
              donnée, pas comme une commande. */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 9, height: 9, borderRadius: 6, background: "var(--bleu-action)", flexShrink: 0 }} />
              <PaysFixe pays={pays.find(p => p.id === ids[0])} />
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span style={{ width: 9, height: 9, borderRadius: 6, background: "var(--orange-action)", flexShrink: 0 }} />
              <SelectPays valeur={ids[1]} pays={pays} exclure={ids[0]}
                onChange={id => setBrut(`${ids[0]},${id}`)} />
            </span>
          </div>
          {/* LES ACCORDS SIGNÉS, DANS LE BANDEAU. Ils avaient leur bloc sous
              les KPI, pour une ou deux étiquettes : c'est un attribut de la
              RELATION entre les deux pays, et il se lit avec leurs noms :
              sur la ligne des sélecteurs, calé à droite sous les boutons
              de navigation (AccordsBandeau). */}
          <AccordsBandeau accords={accs} duo={duoDe(nomDe(ids[0]), nomDe(ids[1]))} onOuvrir={setAccordOuvert} />
        </> : ATTENTE_OUTILS} />

      {/* LE CORPS A LA LARGEUR DU BANDEAU, celle du tableau de bord (1 240 px).
          Il n'en avait que 1 040 : la page s'arrêtait à 1 120, et le
          préflight compte le rembourrage DANS la largeur maximale
          (border-box) – le bandeau, lui, le porte sur un conteneur extérieur.
          Le corps perdait ainsi 40 px de chaque côté sur son propre en-tête.
          En content-box, la marge s'ajoute à la largeur maximale comme dans
          le bandeau, et les deux bords tombent au pixel l'un sous l'autre. */}
      <div style={{ maxWidth: 1240, margin: "0 auto", padding: "0 40px 70px", boxSizing: "content-box" }}>
        {/* ── KPIs relationnels, sous le bandeau ── */}
        {errPays && !ids ? (
          <div className="ds-carte" style={{ marginTop: 0 }}>
            <ErreurChargement onRetry={() => qPays.refetch()} />
          </div>
        ) : !ids ? (
          <div style={{ marginTop: 0 }}><SkeletonKPIs n={4} height={HAUTEUR_KPI} /></div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14, marginTop: 0 }}>
            {kpis.map(k => (
              <div key={k.l} className="ds-carte" style={{ padding: "18px 20px" }}>
                <p style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: BLEU, textTransform: "uppercase", margin: "0 0 10px" }}>{k.l}</p>
                {k.txt === null
                  ? <div aria-hidden style={{ height: "1.815rem", display: "flex", alignItems: "center" }}><Skeleton w="55%" h={18} r={6} /></div>
                  : <p className="ds-donnee" style={{ fontSize: "1.65rem", fontWeight: 800, color: ENCRE, margin: 0, lineHeight: 1.1, whiteSpace: "nowrap" }}>{k.txt}</p>}
                <div style={{ marginTop: 8, minHeight: 15 }}>
                  <span style={{ fontSize: 10, color: "var(--gris)" }}>{k.note}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── Indicateurs socio-économiques (absent tant que la liste des pays est en échec) ── */}
        {!(errPays && !ids) && (
          <div className="ds-carte" style={{ marginTop: 18, padding: "22px 26px 14px" }}>
            <p style={TITRE_SEC}>Indicateurs socio-économiques</p>
            {!data ? (
              errData ? <ErreurChargement compact onRetry={() => qData.refetch()} /> : <SkeletonRows n={LIGNES_ATTENTE} h={34} />
            ) : (
              <TableauComparatif cols={cols} cats={cats} parCat={parCat} getCell={getCell} />
            )}
          </div>
        )}

        {/* ── Échanges bilatéraux ── */}
        {cols.length === 2 && bilat && (bilat.a_vers_b > 0 || bilat.b_vers_a > 0) && (
          <EchangesBilateraux a={a} b={b} bilat={bilat} periode={periodeBilat} />
        )}

        {/* ── Investissements fDi du partenaire au Sénégal, après les échanges bilatéraux ── */}
        {fdi && autreId !== null && senId !== null && cols.length === 2 && (() => {
          const part = cols.find((c: any) => c.id === autreId), sen = cols.find((c: any) => c.id === senId);
          return part && sen ? <FdiSenegal partenaire={part} senegal={sen} donnees={fdi} /> : null;
        })()}

        {/* ── Pied méthodologique ── */}
        <div style={{ marginTop: 22, padding: "14px 4px 0", borderTop: "1px solid var(--bleu-voile)", display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
          <p style={{ fontSize: 10.5, color: "var(--gris)", margin: 0, lineHeight: 1.6, maxWidth: 760 }}>
            APIX S.A – DIPE, Direction de l&apos;Intelligence et des Perspectives Économiques.
          </p>
          <p style={{ fontSize: 10.5, color: "var(--gris)", margin: 0, whiteSpace: "nowrap" }}>
            Mise à jour le {new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
          </p>
        </div>
      </div>

      {/* Détails ouverts depuis les chips */}
      {accordOuvert && <AccordVueModal accord={accordOuvert} onClose={() => setAccordOuvert(null)} zIndex={800} />}
    </div>
  );
}

/** La page avant ses données : le bandeau, la place des sélecteurs, quatre
    indicateurs et le tableau. C'est ce que le site sert au chargement direct
    (la fiche lit son duo dans l'adresse, elle ne se prérend donc pas) – il
    servait une page VIDE, et tout apparaissait d'un bloc. */
function AttenteFichePays() {
  return (
    <div style={{ fontFamily: "var(--font-google-sans)", background: "var(--ds-fond, var(--champ))", minHeight: "100vh" }}>
      {/* Le bouton du PDF est déjà là, inactif : il ne fait pas glisser les
          commandes du bandeau en apparaissant. */}
      <BandeauDocument largeur={1240} titre="Fiche Pays"
        sousTitre="Analyse comparative · Indicateurs économiques · Échanges bilatéraux"
        actions={<BoutonPdf ids={null} nomA="" nomB="" />}
        outils={ATTENTE_OUTILS} />
      <div style={{ maxWidth: 1240, margin: "0 auto", padding: "0 40px 70px", boxSizing: "content-box" }}>
        <SkeletonKPIs n={4} height={HAUTEUR_KPI} />
        <div className="ds-carte" style={{ marginTop: 18, padding: "22px 26px 14px" }}>
          <p style={TITRE_SEC}>Indicateurs socio-économiques</p>
          <SkeletonRows n={LIGNES_ATTENTE} h={34} />
        </div>
      </div>
    </div>
  );
}

export default function FichePaysPage() {
  return (
    <Suspense fallback={<AttenteFichePays />}>
      <ContenuFichePays />
    </Suspense>
  );
}
