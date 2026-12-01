"use client";

// fDi Markets – les trois bases du fournisseur, sous leur nom d'origine.
//
//   PROJECT DATABASE   les projets annoncés. Seule base chargée à ce jour.
//   INVESTOR SIGNALS   les intentions déclarées, en amont du projet.
//   COMPANY DATABASE   les entreprises investisseuses.
//
// Les deux dernières sont annoncées avant d'être remplies, et le disent : un
// onglet qui n'existe pas laisse croire que la source s'arrête là.
//
// Sous « Project database », trois vues, deux natures de travail :
//
//   PROJETS       ce qui est entré. Les montants et effectifs estimés par
//                 l'algorithme du Financial Times y sont marqués : afficher une
//                 estimation comme un fait exposerait à une contradiction
//                 publique.
//
//   ENTREPRISES   l'arbitrage des noms tronqués par la source. La décision
//                 porte sur TOUS les projets qui portent le même texte brut –
//                 « Banque de dévelo… » en couvre quatre, c'est une seule
//                 décision, pas quatre. Chaque libellé arrive pré-rempli du
//                 nom complet proposé par le serveur ; Entrée valide et passe
//                 au suivant, le Sénégal d'abord (cf. VueEntreprises).
//
//   VERSER UNE CAPTURE  la mise à jour du relevé : une capture de page fDi
//                 collée ici est lue par le serveur, comparée au relevé, puis
//                 versée après vérification (cf. capture.tsx). Même onglet sous
//                 « Investor signals ».
//
//   DESCRIPTIONS  la saisie de ce que le tableau de la source ne donne pas. Il
//                 y en a des centaines : cette vue est faite pour la série, un
//                 projet à la fois, sans jamais quitter le clavier.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Loader2, Pencil, X } from "lucide-react";

import { API_BASE } from "@/lib/api";
import { authHeaders } from "@/lib/authHeaders";
import { Avis, Carte, ChampRecherche, Compteur, Segments, btnPrincipal, btnSecondaire, IS, TH, TD } from "@/components/admin/UIAdmin";
import { BoutonPrincipal } from "@/components/admin/EnteteAdmin";
import VueSignaux from "./vue-signaux";
import VerserCapture from "./capture";
import NomModifiable, { messageNom } from "./nom-modifiable";
import { AvisSuppression, SupprimerLigne, supprimerLigne, type Suppression } from "./supprimer-ligne";

type Projet = {
  id: number; lot: string; ligne: number; periode: string;
  entreprise: string | null; entreprise_brut: string | null; entreprise_tronquee: boolean;
  parent: string | null; statut_entreprise: "resolu" | "propose" | "en_attente";
  // La société mère se nomme sur place comme l'entreprise : le texte de fDi,
  // et ce qui reste à trancher – un nom coupé que rien n'a encore complété.
  parent_brut: string | null; parent_a_trancher: boolean;
  source: string | null; destination: string | null;
  source_resolue: boolean; destination_resolue: boolean;
  secteur: string | null; sous_secteur: string | null; activite: string | null; type_projet: string | null;
  capex_musd: number | null; capex_estime: boolean | null;
  emplois: number | null; emplois_estime: boolean | null;
  // Savoir qu'une description existe suffit au tableau ; le texte, lui, ne
  // monte plus dans la liste – cf. ProjetFiche.
  a_description: boolean;
  origine: "import" | "saisie";
  // Le seul libellé brut que la liste transporte : la destination telle que
  // fDi l'écrit. L'ordre du tableau, lui, est celui de la liste fDi triée par
  // date, calculé en base (ORDRE_FDI).
  dest_brut: string | null;
};

/** LA LIGNE ENTIÈRE, DEMANDÉE À L'UNITÉ.
 *
 *  Ces champs-là ne servent qu'au formulaire de correction, c'est-à-dire à UNE
 *  ligne à la fois. Les faire voyager dans la liste, c'était dix-huit
 *  méga-octets à chaque chargement – et plusieurs de plus une fois les seize
 *  mille descriptions écrites. On va les chercher à l'ouverture de la fiche. */
type ProjetFiche = Projet & {
  description_en: string | null; description_fr: string | null;
  champs_verrouilles: string[];
  // Les cases telles que fDi les écrit – « Mar 2014 », « * $9.60m ». C'est
  // ce que le formulaire modifie, et ce que le serveur sait relire.
  brut: LigneBrute;
  // Les postes du référentiel auxquels la ligne est rattachée : le formulaire
  // s'en sert pour présélectionner ses listes.
  ids: Partial<Record<ClefListe, number | null>>;
};
type LigneBrute = {
  date: string; parent: string | null; entreprise: string | null;
  source: string | null; dest: string | null; secteur: string | null;
  sous_secteur: string | null; activite: string | null; type: string | null;
  capex: string; emplois: string;
};
type Candidat = { id: number; nom: string; origine: "memoire" | "prefixe" };
/** Le nom complet proposé par le serveur (API Claude) pour un libellé tronqué.
 *  `nom` vide : demandé, mais rien de sûr à proposer. Rien n'est jamais
 *  rattaché sans qu'un humain l'ait validé. */
type Proposition = { nom: string | null; confiance: "haute" | "moyenne" | "basse"; indice: string | null };
type Groupe = {
  brut: string; tronque: boolean; nb_projets: number;
  /** Un projet au moins vient du Sénégal ou y va : ces libellés passent d'abord. */
  senegal: boolean;
  entreprise_id: number | null; entreprise_nom: string | null;
  /** Les sociétés mères qui disent autre chose que le libellé lui-même. */
  meres: string[];
  proposition: Proposition | null;
  candidats: Candidat[];
  projets: { id: number; ligne: number; periode: string; lot: string;
             secteur: string | null; type: string | null; capex_musd: number | null;
             // LE PAYS EST LE DISCRIMINANT. C'est en le lisant qu'on voit qu'un
             // même texte tronqué recouvre deux entreprises : « Standard
             // Chartere… » vaut « Standard Chartered Kenya Bank » sur les six
             // lignes kényanes et « Standard Chartered Bank » sur les autres.
             destination: string | null; origine: string | null }[];
};

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

/** Un montant estimé ne se lit pas comme un montant déclaré. Le « ≈ » le dit
    sans bruit, l'infobulle l'explique. */
function Valeur({ v, estime, unite }: { v: number | null; estime: boolean | null; unite?: string }) {
  if (v == null) return <span style={{ color: "var(--gris)" }}>–</span>;
  return (
    <span title={estime ? "Valeur estimée par l'algorithme du Financial Times, non déclarée" : "Valeur déclarée"}
      style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums",
        color: estime ? "var(--gris-fort)" : "var(--encre)" }}>
      {estime && <span style={{ color: "var(--orange)", fontWeight: 700 }}>≈ </span>}
      {nf.format(v)}{unite ? ` ${unite}` : ""}
    </span>
  );
}

/** Un pays du référentiel s'écrit en français. Un pays que le rapprochement
    n'a pas atteint garde le libellé anglais de la source, en gris et signalé :
    la lacune se voit, et personne ne prend « Turkey » pour un nom canonique. */
function Pays({ nom, resolu }: { nom: string | null; resolu: boolean }) {
  if (!nom) return <span style={{ color: "var(--gris)" }}>–</span>;
  if (resolu) return <>{nom}</>;
  return (
    <span title="Libellé de la source, non rapproché du référentiel pays."
      style={{ color: "var(--gris-fort)", fontStyle: "italic" }}>{nom}</span>
  );
}

function Pastille({ children, couleur, titre }: {
  children: React.ReactNode; couleur: string; titre?: string;
}) {
  return (
    <span title={titre} style={{
      fontSize: 9, fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase",
      color: couleur, background: `color-mix(in srgb, ${couleur} 10%, transparent)`,
      padding: "2px 7px", borderRadius: 6, whiteSpace: "nowrap", flexShrink: 0,
    }}>{children}</span>
  );
}

// ── Le formulaire d'une ligne : le même pour corriger et pour ajouter ─────────
// On ne retape plus les nomenclatures, on les CHOISIT. Les listes s'affichent
// en ANGLAIS – la langue de fDi, celle qu'on a sous les yeux en recopiant une
// capture – avec le français dessous, celui que la plateforme publiera. C'est
// l'anglais qui repart au serveur, où le MÊME analyseur que l'import le
// rapproche : un seul chemin d'interprétation de la donnée, quel que soit le
// geste qui l'a produite.
//
// Quatre cases restent libres, faute de liste qui puisse les contenir : la
// société mère, l'entreprise, le montant et l'effectif. Pour les deux nombres,
// l'astérisque de fDi devient une case à cocher et la devise disparaît – on
// saisit une valeur, pas une notation. La notation, c'est l'affaire du code.

type Poste = { id: number; en: string; fr: string; secteur_id?: number };
type Referentiels = {
  types: Poste[]; secteurs: Poste[]; sous_secteurs: Poste[];
  activites: Poste[]; pays: Poste[];
};
type ClefListe = "type" | "source" | "dest" | "secteur" | "sous_secteur" | "activite";

/** Ce que la fiche envoie : les cases du relevé, et les descriptions.
 *
 *  Les secondes ne sont pas des cases : la source ne les donne pas dans son
 *  tableau, elles s'écrivent à la main. Elles voyagent avec la ligne pour qu'un
 *  seul enregistrement suffise – décrire un projet et corriger son montant sont
 *  deux gestes sur le même objet. */
type Saisie = LigneBrute & { description_en: string; description_fr: string };

/** Une fiche vierge : rien n'est prérempli, tout se choisit ou se saisit. */
const LIGNE_VIDE: LigneBrute = {
  date: "", parent: "", entreprise: "", source: "", dest: "", secteur: "",
  sous_secteur: "", activite: "", type: "", capex: "", emplois: "",
};

const MOIS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MOIS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
                 "septembre", "octobre", "novembre", "décembre"];

/** Sans accent ni casse : « Côte d'Ivoire » se trouve en tapant « cote ». */
const pliage = (v: string) =>
  v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** La clé de tri des destinations, dans l'ordre de fDi.
 *
 *  Tout ce qui n'est pas ASCII est retiré, accents compris : c'est ce qui range
 *  « São Tomé » avant « Senegal », comme la source le fait. Les points de
 *  suspension d'un libellé tronqué disparaissent du même geste – ils ne
 *  décrivent pas le pays, ils disent seulement que la colonne était trop
 *  étroite, et les laisser ferait dépendre l'ordre de la largeur d'affichage. */
const ordreFdi = (v: string | null) =>
  (v ?? "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "").toLowerCase();

// ── Une liste déroulante avec recherche ──────────────────────────────────────
// 273 sous-secteurs ne se parcourent pas à la molette. On tape trois lettres du
// libellé anglais – ou du français, la recherche porte sur les deux – et la
// liste se réduit. Le clavier suffit : flèches, Entrée, Échap.
function ChampListe({ options, valeur, onChoisir, placeholder, vide, autoriseVide = true }: {
  options: Poste[];
  valeur: Poste | null;
  onChoisir: (p: Poste | null) => void;
  placeholder: string;
  /** Ce qu'on affiche quand rien n'est choisi mais que la source, elle, disait
      quelque chose : un libellé que la nomenclature n'a pas reconnu. */
  vide?: React.ReactNode;
  autoriseVide?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [q, setQ] = useState("");
  const [survol, setSurvol] = useState(0);
  const boite = useRef<HTMLDivElement | null>(null);
  const champ = useRef<HTMLInputElement | null>(null);

  const filtres = useMemo(() => {
    const c = pliage(q.trim());
    if (!c) return options;
    const commence = options.filter(o => pliage(o.en).startsWith(c) || pliage(o.fr).startsWith(c));
    const contient = options.filter(o => !commence.includes(o)
      && (pliage(o.en).includes(c) || pliage(o.fr).includes(c)));
    // Ce qui commence par la saisie d'abord : en recopiant « Financial ser… »
    // on veut « Financial services » en tête, pas « Alternative/renewable ».
    return [...commence, ...contient];
  }, [options, q]);

  const fermer = useCallback(() => { setOuvert(false); setQ(""); setSurvol(0); }, []);

  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: MouseEvent) => {
      if (boite.current && !boite.current.contains(e.target as Node)) fermer();
    };
    document.addEventListener("mousedown", dehors);
    champ.current?.focus();
    return () => document.removeEventListener("mousedown", dehors);
  }, [ouvert, fermer]);

  const prendre = (p: Poste | null) => { onChoisir(p); fermer(); };

  return (
    <div ref={boite} style={{ position: "relative" }}>
      <button
        type="button" onClick={() => setOuvert(o => !o)}
        aria-haspopup="listbox" aria-expanded={ouvert}
        style={{
          ...IS, display: "flex", alignItems: "center", justifyContent: "space-between",
          gap: 8, textAlign: "left", cursor: "pointer", minHeight: 44,
          borderColor: ouvert ? "var(--bleu)" : undefined,
          boxShadow: ouvert ? "0 0 0 3px rgb(var(--bleu-rgb) / 0.14)" : undefined,
        }}
      >
        {valeur ? (
          <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0 }}>
            <span style={{ fontWeight: 600, color: "var(--encre)", overflow: "hidden",
              textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{valeur.en}</span>
            <span style={{ fontSize: 11, color: "var(--gris)", overflow: "hidden",
              textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{valeur.fr}</span>
          </span>
        ) : (
          <span style={{ color: "var(--gris)", overflow: "hidden", textOverflow: "ellipsis",
            whiteSpace: "nowrap" }}>{vide ?? placeholder}</span>
        )}
        <ChevronDown size={15} style={{ color: "var(--gris)", flexShrink: 0 }} />
      </button>

      {ouvert && (
        <div
          role="listbox"
          style={{
            position: "absolute", zIndex: 5, top: "calc(100% + 5px)", left: 0, right: 0,
            background: "var(--carte)", border: "1px solid var(--filet-carte)", borderRadius: 6,
            boxShadow: "var(--ombre-2)", overflow: "hidden",
          }}
        >
          <div style={{ padding: 8, borderBottom: "1px solid var(--bordure)" }}>
            <input
              ref={champ} value={q} placeholder="Filtrer…"
              onChange={e => { setQ(e.target.value); setSurvol(0); }}
              onKeyDown={e => {
                if (e.key === "Escape") { e.preventDefault(); fermer(); }
                if (e.key === "ArrowDown") { e.preventDefault(); setSurvol(i => Math.min(i + 1, filtres.length - 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setSurvol(i => Math.max(i - 1, 0)); }
                if (e.key === "Enter") { e.preventDefault(); if (filtres[survol]) prendre(filtres[survol]); }
              }}
              style={{ ...IS, padding: "7px 10px", fontSize: 13 }}
            />
          </div>
          <div style={{ maxHeight: 260, overflowY: "auto" }}>
            {autoriseVide && (
              <button type="button" onClick={() => prendre(null)}
                style={{ ...ligneListe, color: "var(--gris)", fontStyle: "italic" }}>
                Aucun
              </button>
            )}
            {filtres.length === 0 && (
              <p style={{ padding: "12px 12px 14px", fontSize: 12.5, color: "var(--gris)", margin: 0 }}>
                Rien sous ce nom dans la nomenclature.
              </p>
            )}
            {filtres.map((o, i) => (
              <button
                key={o.id} type="button" role="option" aria-selected={valeur?.id === o.id}
                onMouseEnter={() => setSurvol(i)} onClick={() => prendre(o)}
                style={{
                  ...ligneListe,
                  background: i === survol ? "color-mix(in srgb, var(--bleu) 8%, transparent)" : "transparent",
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 600, color: "var(--encre)" }}>{o.en}</span>
                    <span style={{ display: "block", fontSize: 11.5, color: "var(--gris)" }}>{o.fr}</span>
                  </span>
                  {valeur?.id === o.id && <Check size={14} style={{ color: "var(--bleu)", flexShrink: 0 }} />}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const ligneListe: React.CSSProperties = {
  display: "block", width: "100%", textAlign: "left", padding: "8px 12px",
  border: "none", background: "transparent", cursor: "pointer", fontSize: 13,
  fontFamily: "inherit", lineHeight: 1.35,
};

/** L'intitulé d'une case, avec la pastille des cases protégées. */
function Etiquette({ children, verrouille }: { children: React.ReactNode; verrouille?: boolean }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11,
      fontWeight: 700, color: "var(--gris-fort)", marginBottom: 6,
      letterSpacing: "0.03em", textTransform: "uppercase" }}>
      {children}
      {verrouille && (
        <Pastille couleur="var(--violet)"
          titre="Corrigée à la main : un réimport du relevé ne la réécrira pas.">corrigée</Pastille>
      )}
    </span>
  );
}

/** Un groupe de cases, sous son titre. Quatre blocs valent mieux qu'une grille
    de onze champs où l'œil ne sait plus où il en est. */
function Bloc({ titre, children, colonnes = 3 }: {
  titre: string; children: React.ReactNode; colonnes?: number;
}) {
  return (
    <section style={{ marginTop: 20 }}>
      <h3 style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: "0.13em",
        textTransform: "uppercase", color: "var(--gris)", margin: "0 0 10px",
        paddingBottom: 7, borderBottom: "1px solid var(--bordure)" }}>{titre}</h3>
      <div style={{ display: "grid", gap: 14,
        gridTemplateColumns: `repeat(auto-fit, minmax(${colonnes >= 3 ? 210 : 260}px, 1fr))` }}>
        {children}
      </div>
    </section>
  );
}

/** La case à cocher qui remplace l'astérisque de fDi. */
function Coche({ actif, onBascule, titre }: {
  actif: boolean; onBascule: () => void; titre: string;
}) {
  return (
    <button
      type="button" role="switch" aria-checked={actif} onClick={onBascule} title={titre}
      style={{
        display: "inline-flex", alignItems: "center", gap: 6, marginTop: 7,
        border: "none", background: "transparent", padding: 0, cursor: "pointer",
        fontFamily: "inherit", fontSize: 12, color: actif ? "var(--orange)" : "var(--gris)",
        fontWeight: actif ? 700 : 500,
      }}
    >
      <span style={{
        width: 15, height: 15, borderRadius: 6, flexShrink: 0,
        border: `1.5px solid ${actif ? "var(--orange)" : "var(--bordure-forte, var(--bordure))"}`,
        background: actif ? "var(--orange)" : "transparent",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
      }}>
        {actif && <Check size={11} strokeWidth={3.2} style={{ color: "var(--carte)" }} />}
      </span>
      Valeur estimée
    </button>
  );
}

// L'état du formulaire. Les listes gardent un Poste ; les nombres, du texte,
// parce qu'une saisie en cours n'est pas encore un nombre.
type EtatSaisie = {
  mois: string; annee: string;
  parent: string; entreprise: string;
  capex: string; capexUnite: "m" | "bn"; capexEstime: boolean;
  emplois: string; emploisEstime: boolean;
} & Record<ClefListe, Poste | null>;

/** « * $9.60m » → la valeur, l'échelle et le drapeau. L'inverse de ce que le
    serveur écrit ; les deux doivent rester d'accord. */
function lireMontant(v: string): { valeur: string; unite: "m" | "bn"; estime: boolean } {
  const m = /^\s*(\*)?\s*\$?\s*([\d\s.,]+?)\s*(bn|m)?\s*$/i.exec(v || "");
  if (!m) return { valeur: "", unite: "m", estime: false };
  return {
    valeur: (m[2] || "").replace(/[\s,]/g, ""),
    unite: (m[3] || "m").toLowerCase() === "bn" ? "bn" : "m",
    estime: Boolean(m[1]),
  };
}

function lireEntier(v: string): { valeur: string; estime: boolean } {
  const m = /^\s*(\*)?\s*([\d\s,]+)\s*$/.exec(v || "");
  if (!m) return { valeur: "", estime: false };
  return { valeur: (m[2] || "").replace(/[\s,]/g, ""), estime: Boolean(m[1]) };
}

function FormulaireLigne({ valeurs, ids, nomenclature, titre, verrous, notes,
                          descriptions, onFermer, onEnvoyer }: {
  valeurs: LigneBrute;
  /** Les postes auxquels la ligne est DÉJÀ rattachée : c'est eux qu'on
      présélectionne, et non le libellé brut, souvent tronqué. */
  ids?: Partial<Record<ClefListe, number | null>>;
  nomenclature: Referentiels | null;
  titre: string; sousTitre?: React.ReactNode;
  verrous?: string[];
  notes?: Partial<Record<keyof LigneBrute, React.ReactNode>>;
  onFermer: () => void;
  /** Les descriptions déjà saisies, à reprendre telles quelles. */
  descriptions?: { en: string; fr: string };
  onEnvoyer: (v: Saisie) => Promise<string[] | null>;
}) {
  const [envoi, setEnvoi] = useState(false);
  const [descEn, setDescEn] = useState(descriptions?.en ?? "");
  const [descFr, setDescFr] = useState(descriptions?.fr ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [alertes, setAlertes] = useState<string[]>([]);

  // L'état de départ, calculé une fois : les postes viennent des identifiants
  // du projet, les nombres de la notation que le serveur a rendue.
  const depart = useMemo<EtatSaisie>(() => {
    const trouver = (liste: Poste[] | undefined, id: number | null | undefined) =>
      (id == null ? null : liste?.find(o => o.id === id) ?? null);
    const d = /^([A-Za-z]{3})\s+(\d{4})$/.exec(valeurs.date || "");
    const c = lireMontant(valeurs.capex);
    const e = lireEntier(valeurs.emplois);
    return {
      mois: d ? String(MOIS_EN.indexOf(d[1]) + 1) : "",
      annee: d ? d[2] : (/^\d{4}$/.test(valeurs.date || "") ? valeurs.date : ""),
      parent: valeurs.parent ?? "", entreprise: valeurs.entreprise ?? "",
      type: trouver(nomenclature?.types, ids?.type),
      source: trouver(nomenclature?.pays, ids?.source),
      dest: trouver(nomenclature?.pays, ids?.dest),
      secteur: trouver(nomenclature?.secteurs, ids?.secteur),
      sous_secteur: trouver(nomenclature?.sous_secteurs, ids?.sous_secteur),
      activite: trouver(nomenclature?.activites, ids?.activite),
      capex: c.valeur, capexUnite: c.unite, capexEstime: c.estime,
      emplois: e.valeur, emploisEstime: e.estime,
    };
  }, [valeurs, ids, nomenclature]);

  const [f, setF] = useState<EtatSaisie>(depart);
  const maj = <K extends keyof EtatSaisie>(k: K, v: EtatSaisie[K]) => setF(x => ({ ...x, [k]: v }));

  // Un sous-secteur appartient à un secteur : n'offrir que les siens évite de
  // ranger « Retail banking » sous « Automotive OEM », ce qu'aucune capture ne
  // dira jamais mais qu'un menu de 273 lignes rend possible d'un clic.
  const sousSecteurs = useMemo(() => {
    const tous = nomenclature?.sous_secteurs ?? [];
    return f.secteur ? tous.filter(s => s.secteur_id === f.secteur!.id) : tous;
  }, [nomenclature, f.secteur]);

  // Ce qui part au serveur. Une liste qu'on n'a pas touchée renvoie le libellé
  // BRUT d'origine : le relevé est verbatim, et remplacer « Central African R… »
  // par le nom entier au seul motif qu'on a ouvert la fiche effacerait ce que la
  // source a réellement écrit – et poserait un verrou que personne n'a demandé.
  const aEnvoyer = (): Saisie => {
    const liste = (k: ClefListe, brut: string | null) =>
      f[k] ? (f[k]!.id === depart[k]?.id ? (brut ?? "") : f[k]!.en) : (depart[k] ? "" : (brut ?? ""));
    const nombre = (v: string) => v.trim().replace(/\s/g, "").replace(",", ".");
    return {
      date: f.annee.trim()
        ? (f.mois ? `${MOIS_EN[Number(f.mois) - 1]} ${f.annee.trim()}` : f.annee.trim())
        : "",
      parent: f.parent.trim(), entreprise: f.entreprise.trim(),
      source: liste("source", valeurs.source), dest: liste("dest", valeurs.dest),
      secteur: liste("secteur", valeurs.secteur),
      sous_secteur: liste("sous_secteur", valeurs.sous_secteur),
      activite: liste("activite", valeurs.activite),
      type: liste("type", valeurs.type),
      capex: nombre(f.capex) ? `${f.capexEstime ? "* " : ""}$${nombre(f.capex)}${f.capexUnite}` : "",
      emplois: nombre(f.emplois) ? `${f.emploisEstime ? "* " : ""}${nombre(f.emplois)}` : "",
      description_en: descEn.trim(), description_fr: descFr.trim(),
    };
  };

  const envoyer = async () => {
    setEnvoi(true); setErreur(null); setAlertes([]);
    try {
      const a = await onEnvoyer(aEnvoyer());
      if (a && a.length) { setAlertes(a); setEnvoi(false); return; }
      onFermer();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Enregistrement impossible.");
      setEnvoi(false);
    }
  };

  const V = (colonne: string) => verrous?.includes(colonne);
  // Le libellé que la source donnait, quand la nomenclature ne l'a pas reconnu :
  // la case est vide, mais on montre ce qu'il y avait, sinon la lacune disparaît.
  const orphelin = (k: ClefListe, brut: string | null) =>
    !depart[k] && brut ? <span style={{ fontStyle: "italic" }}>{brut} – non reconnu</span> : undefined;

  return (
    <div
      role="dialog" aria-modal="true" aria-label={titre}
      onClick={e => { if (e.target === e.currentTarget) onFermer(); }}
      onKeyDown={e => { if (e.key === "Escape") onFermer(); }}
      style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgb(var(--encre-rgb) / 0.45)",
        backdropFilter: "blur(2px)", display: "flex", alignItems: "flex-start",
        justifyContent: "center", padding: "4vh 16px", overflowY: "auto" }}
    >
      <div style={{ background: "var(--carte)", border: "1px solid var(--filet-carte)", borderRadius: 6,
        padding: "24px 28px 22px", width: "100%", maxWidth: 880,
        boxShadow: "var(--ombre-2)" }}>

        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between",
          gap: 16, paddingBottom: 14, borderBottom: "1px solid var(--bordure)" }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: "var(--encre)", margin: 0,
              letterSpacing: "-0.01em" }}>{titre}</h2>
          </div>
          <button type="button" onClick={onFermer} aria-label="Fermer"
            style={{ ...btnSecondaire, padding: "4px 8px", flexShrink: 0, lineHeight: 0 }}>
            <X size={15} />
          </button>
        </div>

        {erreur && <div style={{ marginTop: 16 }}><Avis ton="erreur">{erreur}</Avis></div>}
        {alertes.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <Avis ton="info">
              Enregistré, mais ces cases n&apos;ont pas pu être rattachées au référentiel – leur
              texte est conservé, elles ne compteront dans aucun filtre :
              <ul style={{ margin: "6px 0 0 18px" }}>
                {alertes.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            </Avis>
          </div>
        )}

        {!nomenclature && (
          <p style={{ marginTop: 18, fontSize: 13, color: "var(--gris)",
            display: "flex", alignItems: "center", gap: 8 }}>
            <Loader2 size={14} className="tourne" /> Chargement des nomenclatures…
          </p>
        )}

        {nomenclature && (
          <>
            <Bloc titre="Période et nature">
              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("annee") || V("mois")}>Période</Etiquette>
                <div style={{ display: "flex", gap: 8 }}>
                  <select value={f.mois} onChange={e => maj("mois", e.target.value)}
                    aria-label="Mois" style={{ ...IS, flex: 1, minHeight: 44, cursor: "pointer" }}>
                    <option value="">Mois –</option>
                    {MOIS_FR.map((m, i) => (
                      <option key={m} value={i + 1}>{MOIS_EN[i]} · {m}</option>
                    ))}
                  </select>
                  <input value={f.annee} onChange={e => maj("annee", e.target.value.replace(/\D/g, "").slice(0, 4))}
                    inputMode="numeric" placeholder="2014" aria-label="Année"
                    style={{ ...IS, width: 92, minHeight: 44, textAlign: "center",
                      fontVariantNumeric: "tabular-nums" }} />
                </div>
              </label>

              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("type_brut")}>Type de projet</Etiquette>
                <ChampListe options={nomenclature.types} valeur={f.type}
                  onChoisir={p => maj("type", p)} placeholder="Choisir un type"
                  vide={orphelin("type", valeurs.type)} />
              </label>
            </Bloc>

            <Bloc titre="Investisseur et pays">
              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("entreprise_brut")}>Entreprise</Etiquette>
                <input value={f.entreprise} onChange={e => maj("entreprise", e.target.value)}
                  placeholder="Nom tel que fDi l'écrit" style={{ ...IS, minHeight: 44 }} />
                {notes?.entreprise && (
                  <span style={{ display: "block", fontSize: 11.5, color: "var(--gris)",
                    lineHeight: 1.5, marginTop: 6 }}>{notes.entreprise}</span>
                )}
              </label>

              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("parent_brut")}>Société mère</Etiquette>
                <input value={f.parent} onChange={e => maj("parent", e.target.value)}
                  placeholder="Groupe, si différent" style={{ ...IS, minHeight: 44 }} />
              </label>

              <div />

              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("pays_source_brut")}>Pays d&apos;origine</Etiquette>
                <ChampListe options={nomenclature.pays} valeur={f.source}
                  onChoisir={p => maj("source", p)} placeholder="Choisir un pays"
                  vide={orphelin("source", valeurs.source)} />
              </label>

              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("pays_dest_brut")}>Pays de destination</Etiquette>
                <ChampListe options={nomenclature.pays} valeur={f.dest}
                  onChoisir={p => maj("dest", p)} placeholder="Choisir un pays"
                  vide={orphelin("dest", valeurs.dest)} />
              </label>
            </Bloc>

            <Bloc titre="Classement" colonnes={2}>
              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("secteur_brut")}>Secteur</Etiquette>
                <ChampListe options={nomenclature.secteurs} valeur={f.secteur}
                  onChoisir={p => {
                    maj("secteur", p);
                    // Le sous-secteur suit son secteur : en changer laisserait
                    // sinon en place un poste qui n'en dépend plus.
                    if (p && f.sous_secteur && f.sous_secteur.secteur_id !== p.id) maj("sous_secteur", null);
                  }}
                  placeholder="Choisir un secteur" vide={orphelin("secteur", valeurs.secteur)} />
              </label>

              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("sous_secteur_brut")}>Sous-secteur</Etiquette>
                <ChampListe options={sousSecteurs} valeur={f.sous_secteur}
                  onChoisir={p => maj("sous_secteur", p)}
                  placeholder={f.secteur ? "Choisir un sous-secteur" : "Choisir un secteur d'abord"}
                  vide={orphelin("sous_secteur", valeurs.sous_secteur)} />
              </label>

              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("activite_brut")}>Activité</Etiquette>
                <ChampListe options={nomenclature.activites} valeur={f.activite}
                  onChoisir={p => maj("activite", p)} placeholder="Choisir une activité"
                  vide={orphelin("activite", valeurs.activite)} />
              </label>
            </Bloc>

            <Bloc titre="Montants" colonnes={2}>
              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("capex_musd") || V("capex_estime")}>
                  Investissement
                </Etiquette>
                <div style={{ display: "flex", gap: 8 }}>
                  <div style={{ position: "relative", flex: 1 }}>
                    <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)",
                      fontSize: 13, fontWeight: 700, color: "var(--gris)", pointerEvents: "none" }}>$</span>
                    <input value={f.capex} onChange={e => maj("capex", e.target.value.replace(/[^\d.,\s]/g, ""))}
                      inputMode="decimal" placeholder="9.60" aria-label="Montant"
                      style={{ ...IS, minHeight: 44, paddingLeft: 26, fontVariantNumeric: "tabular-nums" }} />
                  </div>
                  <select value={f.capexUnite} onChange={e => maj("capexUnite", e.target.value as "m" | "bn")}
                    aria-label="Échelle" style={{ ...IS, width: 108, minHeight: 44, cursor: "pointer" }}>
                    <option value="m">millions</option>
                    <option value="bn">milliards</option>
                  </select>
                </div>
                <Coche actif={f.capexEstime} onBascule={() => maj("capexEstime", !f.capexEstime)}
                  titre="Chez fDi, l'astérisque. Une estimation de l'algorithme du Financial Times, non déclarée par l'entreprise." />
              </label>

              <label style={{ display: "block" }}>
                <Etiquette verrouille={V("emplois") || V("emplois_estime")}>Emplois</Etiquette>
                <input value={f.emplois} onChange={e => maj("emplois", e.target.value.replace(/[^\d\s]/g, ""))}
                  inputMode="numeric" placeholder="1012"
                  style={{ ...IS, minHeight: 44, fontVariantNumeric: "tabular-nums" }} />
                <Coche actif={f.emploisEstime} onBascule={() => maj("emploisEstime", !f.emploisEstime)}
                  titre="Chez fDi, l'astérisque. Un effectif estimé par l'algorithme du Financial Times, non déclaré." />
              </label>
            </Bloc>

            <Bloc titre="Description" colonnes={2}>
              <label style={{ display: "block" }}>
                <Etiquette>Description (anglais)</Etiquette>
                <textarea value={descEn} onChange={e => setDescEn(e.target.value)}
                  rows={5} placeholder="Ce que la source ne donne qu'au dépliage."
                  style={{ ...IS, resize: "vertical", lineHeight: 1.5, minHeight: 96 }} />
              </label>
              <label style={{ display: "block" }}>
                <Etiquette>Description (français, facultatif)</Etiquette>
                <textarea value={descFr} onChange={e => setDescFr(e.target.value)}
                  rows={5} placeholder="Traduction ou reformulation, si utile."
                  style={{ ...IS, resize: "vertical", lineHeight: 1.5, minHeight: 96 }} />
              </label>
            </Bloc>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end",
              gap: 10, marginTop: 24, paddingTop: 16, borderTop: "1px solid var(--bordure)" }}>
              <button type="button" onClick={onFermer} style={btnSecondaire}>Annuler</button>
              <button type="button" onClick={envoyer} disabled={envoi}
                style={btnPrincipal(!envoi)}>
                {envoi ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function AdminFdiProjets() {
  const [projets, setProjets] = useState<Projet[]>([]);
  const [groupes, setGroupes] = useState<Groupe[]>([]);
  const [totaux, setTotaux] = useState({ total: 0, sans_description: 0, a_arbitrer: 0 });
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [base, setBase] = useState<"projets" | "signaux" | "entreprises">("projets");
  // La saisie des descriptions avait sa propre vue, en série. Elle a disparu :
  // les deux champs sont maintenant dans la fiche de correction, avec le reste
  // de la ligne. Décrire un projet et corriger un montant sont deux gestes sur
  // le MÊME objet ; les séparer obligeait à ouvrir deux écrans pour une ligne.
  const [vue, setVue] = useState<"projets" | "entreprises" | "capture">("projets");
  // Sous « Investor signals » : la liste, ou le versement d'une capture.
  const [vueSignaux, setVueSignaux] = useState<"liste" | "capture">("liste");
  const [recherche, setRecherche] = useState("");
  // Les nomenclatures ne bougent pas d'une session à l'autre : on les charge une
  // fois, pas à chaque ouverture du formulaire.
  const [nomenclature, setNomenclature] = useState<Referentiels | null>(null);

  // La page affichée, et ce que le serveur en dit. Le tri, le filtrage et le
  // découpage se faisaient ici, sur les seize mille huit cents lignes qu'il
  // fallait donc avoir reçues. Ils se font en base ; l'écran n'en demande plus
  // que quinze à la fois.
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [retenues, setRetenues] = useState(0);
  const [pageArb, setPageArb] = useState(1);
  const [pagesArb, setPagesArb] = useState(1);
  const [libelles, setLibelles] = useState(0);
  // Le Sénégal d'abord, par défaut : c'est le pays de la plateforme, et une
  // cinquantaine de libellés y suffisent.
  const [ordreArb, setOrdreArb] = useState<"senegal" | "projets">("senegal");
  const [libellesSenegal, setLibellesSenegal] = useState(0);
  const [propositionsActives, setPropositionsActives] = useState(false);

  // La recherche frappée, et celle qui part vraiment. Sans ce délai, taper
  // « Chery » lancerait cinq requêtes dont quatre pour rien.
  const [rechercheEnvoyee, setRechercheEnvoyee] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setRechercheEnvoyee(recherche.trim()), 250);
    return () => clearTimeout(t);
  }, [recherche]);
  // Une nouvelle recherche ramène au premier écran : rester en page 12 d'un
  // résultat qui n'en compte plus que deux n'aurait aucun sens. L'ajustement se
  // fait pendant le rendu, non dans un effet, qui provoquerait un second rendu
  // et une requête pour la mauvaise page.
  const [rechercheVue, setRechercheVue] = useState(rechercheEnvoyee);
  if (rechercheEnvoyee !== rechercheVue) { setRechercheVue(rechercheEnvoyee); setPage(1); }

  // Le tableau reflète-t-il encore la base ? Un arbitrage change des noms
  // d'entreprise dans les projets, mais l'écran des projets n'est pas à
  // l'écran : on note la dette et on la solde en y revenant, plutôt que de
  // faire attendre l'arbitrage pour un tableau que personne ne regarde.
  const [projetsAJour, setProjetsAJour] = useState(true);

  const chargerProjets = useCallback(async () => {
    const u = new URL(`${API_BASE}/fdi/projets`, window.location.origin);
    u.searchParams.set("page", String(page));
    u.searchParams.set("par_page", String(PAR_PAGE));
    if (rechercheEnvoyee) u.searchParams.set("q", rechercheEnvoyee);
    const r = await fetch(u.toString());
    if (!r.ok) throw new Error();
    const p = await r.json();
    setProjets(p.projets); setTotaux(p.totaux);
    setPages(p.pages); setRetenues(p.retenues); setProjetsAJour(true);
  }, [page, rechercheEnvoyee]);

  const chargerArbitrage = useCallback(async () => {
    const r = await fetch(`${API_BASE}/fdi/arbitrage?page=${pageArb}&par_page=${PAR_PAGE_ARB}&ordre=${ordreArb}`);
    if (!r.ok) throw new Error();
    const a = await r.json();
    setGroupes(a.groupes); setPagesArb(a.pages); setLibelles(a.libelles ?? 0);
    setLibellesSenegal(a.libelles_senegal ?? 0); setPropositionsActives(!!a.propositions_actives);
  }, [pageArb, ordreArb]);

  // Chacune des deux vues rappelle SA page quand elle change. Le premier rendu
  // les déclenche toutes les deux : les compteurs du bandeau viennent des
  // projets, la file d'arbitrage de l'autre, et l'on veut les deux d'emblée.
  const [erreurVue, setErreurVue] = useState(false);
  useEffect(() => {
    let vivant = true;
    chargerProjets().catch(() => { if (vivant) setErreurVue(true); })
      .finally(() => { if (vivant) setChargement(false); });
    return () => { vivant = false; };
  }, [chargerProjets]);
  useEffect(() => { chargerArbitrage().catch(() => setErreurVue(true)); }, [chargerArbitrage]);
  useEffect(() => {
    setErreur(erreurVue
      ? "Projets indisponibles. Vérifier que la migration 134 est appliquée et qu'un lot a été importé."
      : null);
  }, [erreurVue]);

  // Retour sur le tableau après un arbitrage : on solde la dette, en silence.
  useEffect(() => {
    if (vue === "projets" && !projetsAJour) chargerProjets().catch(() => {});
  }, [vue, projetsAJour, chargerProjets]);
  useEffect(() => {
    fetch(`${API_BASE}/fdi/referentiels`)
      .then(r => (r.ok ? r.json() : null))
      .then(r => { if (r) setNomenclature(r); })
      .catch(() => {});
  }, []);

  const annoncer = (t: string) => { setMessage(t); setTimeout(() => setMessage(null), 4000); };

  return (
    <div style={{ padding: "32px 40px", maxWidth: 1280, margin: "0 auto", fontFamily: "var(--font-google-sans)" }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--encre)", marginBottom: 18 }}>
        fDi Markets
      </h1>

      {/* Les trois bases du fournisseur, sous leur nom d'origine : c'est celui
          que les analystes lisent dans fDi, et le traduire ferait chercher. */}
      <div style={{ marginBottom: 18 }}>
        <Segments
          options={[
            { v: "projets" as const,     l: "Project database" },
            { v: "signaux" as const,     l: "Investor signals" },
            { v: "entreprises" as const, l: "Company database" },
          ]}
          value={base} onChange={setBase}
        />
      </div>

      {base === "signaux" ? (
        <>
          <div style={{ marginBottom: 16 }}>
            <Segments
              options={[
                { v: "liste" as const,   l: "Signaux" },
                { v: "capture" as const, l: "Verser une capture" },
              ]}
              value={vueSignaux} onChange={setVueSignaux}
            />
          </div>
          {vueSignaux === "capture" ? <VerserCapture base="signaux" /> : <VueSignaux />}
        </>
      ) : base !== "projets" ? (
        <ABientot base={base} />
      ) : (
      <>
      {erreur && <div style={{ marginBottom: 18 }}><Avis ton="erreur">{erreur}</Avis></div>}
      {message && vue !== "entreprises" && <div style={{ marginBottom: 18 }}><Avis ton="ok">{message}</Avis></div>}

      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <Segments
          options={[
            { v: "projets" as const,      l: "Projets",       n: totaux.total },
            { v: "entreprises" as const,  l: "Entreprises",   n: libelles },
            { v: "capture" as const,      l: "Verser une capture" },
          ]}
          value={vue} onChange={setVue}
        />
        {vue === "projets" && (
          <ChampRecherche value={recherche} onChange={setRecherche}
            placeholder="Rechercher une entreprise, un secteur, un pays…"
            style={{ flex: 1, minWidth: 240 }} />
        )}
      </div>

      {vue === "capture" ? (
        // Un versement ajoute des projets et, souvent, des noms tronqués : les
        // deux autres vues se rafraîchiront en y revenant.
        <VerserCapture base="projets"
          onVerse={() => { setProjetsAJour(false); chargerArbitrage().catch(() => {}); }} />
      ) : chargement ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: "70px 0", color: "var(--gris)" }}>
          <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
          <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
          <span style={{ fontSize: 13 }}>Chargement…</span>
        </div>
      ) : vue === "projets" ? (
        <VueProjets projets={projets} nomenclature={nomenclature} recherche={recherche}
          page={page} pages={pages} retenues={retenues} onPage={setPage}
          onErreur={annoncer}
          // Un nom complété vaut souvent pour d'autres lignes de la page, et
          // change le compte des noms à trancher : la page est rappelée, la
          // file d'arbitrage aussi.
          onNomme={async (t) => {
            annoncer(t);
            await chargerProjets().catch(() => {});
            chargerArbitrage().catch(() => {});
          }}
          onRecharger={async () => {
            await chargerProjets().catch(() => {});
            chargerArbitrage().catch(() => {});
          }}
          onEnregistre={(ligne, nouveau) => {
            // L'état de la ligne AVANT, pour ne bouger les compteurs que de ce
            // qui a réellement changé. Corriger un montant sur une ligne déjà
            // décrite ne doit pas faire fondre « sans description » d'une
            // unité – un compteur faux se remarque, et ruine la confiance dans
            // tout l'écran.
            const avant = nouveau ? null : projets.find(p => p.id === ligne.id) ?? null;
            // Remplacement sur place. Un ajout, lui, appartient à une autre
            // page que celle qu'on regarde – le tri est en base – donc on
            // redemande la page plutôt que de l'insérer où il n'irait pas.
            if (nouveau) chargerProjets().catch(() => {});
            else setProjets(l => l.map(p => (p.id === ligne.id ? ligne : p)));
            // Un ajout n'a pas d'avant : il ne compte que pour son après.
            const delta = (apres: boolean, etait: boolean) =>
              (apres ? 1 : 0) - (nouveau || !avant ? 0 : etait ? 1 : 0);
            setTotaux(t => t && {
              total: t.total + (nouveau ? 1 : 0),
              sans_description: t.sans_description
                + delta(!ligne.a_description, !avant?.a_description),
              a_arbitrer: t.a_arbitrer
                + delta(ligne.statut_entreprise !== "resolu",
                        avant?.statut_entreprise !== "resolu"),
            });
            annoncer(nouveau ? "Projet ajouté." : "Ligne corrigée.");
          }} />
      ) : (
        // L'arbitrage ne rappelle QUE l'arbitrage : une décision d'entreprise
        // ne change rien au tableau des projets tant qu'on ne l'ouvre pas, et
        // celui-ci se rafraîchira à ce moment-là.
        <VueEntreprises groupes={groupes} libelles={libelles} libellesSenegal={libellesSenegal}
          ordre={ordreArb} onOrdre={o => { setOrdreArb(o); setPageArb(1); }}
          propositionsActives={propositionsActives} annonce={message}
          page={pageArb} pages={pagesArb} onPage={setPageArb}
          onFait={async (t) => { annoncer(t); setProjetsAJour(false); await chargerArbitrage(); }} />
      )}
      </>
      )}
    </div>
  );
}

/** Une base annoncée, pas encore chargée. Dire ce qu'elle contient vaut mieux
    qu'un onglet vide : le lecteur sait ce qui viendra, et ce qui manque. */
function ABientot({ base }: { base: "signaux" | "entreprises" }) {
  const t = base === "signaux"
    ? { titre: "Investor signals",
        quoi: "Les intentions déclarées par les investisseurs – recrutement, recherche de site, levée de fonds – en amont de tout projet annoncé.",
        ou: "La nomenclature des signaux est déjà en base, et se consulte dans « Classification fDi Markets »." }
    : { titre: "Company database",
        quoi: "Les entreprises investisseuses : siège, secteur, historique de leurs implantations.",
        ou: "Les entreprises rencontrées dans les projets sont déjà tenues à jour par l'arbitrage des noms, sous « Project database »." };
  return (
    <Carte titre={t.titre}>
      <div style={{ padding: "30px 4px", textAlign: "center" }}>
        <p style={{ fontSize: 13, color: "var(--gris-fort)", lineHeight: 1.7, maxWidth: 620, margin: "0 auto 10px" }}>
          {t.quoi}
        </p>
        <p style={{ fontSize: 12.5, color: "var(--gris)", lineHeight: 1.7, maxWidth: 620, margin: "0 auto" }}>
          Base non encore chargée. {t.ou}
        </p>
      </div>
    </Carte>
  );
}

// ── Vue 1 : les projets ───────────────────────────────────────────────────────

// Quinze, comme une page de la source : l'écran et le relevé se lisent alors
// au même rythme, et vérifier une page revient à comparer deux fois quinze
// lignes plutôt qu'à chercher où la seconde commence.
const PAR_PAGE = 15;
// Vingt libellés d'arbitrage par écran. Le groupe le plus fourni porte cent
// vingt et un projets, tous détaillés pour qu'on puisse les distinguer : au
// delà, la page redeviendrait lourde à charger comme à lire.
const PAR_PAGE_ARB = 20;

/** Les numéros à afficher autour de la page courante, sans jamais dérouler les
    centaines de pages que compte le relevé : premières, dernières, et une
    fenêtre autour de l'endroit où l'on se trouve. Le « … » n'est pas cliquable :
    c'est une ellipse, pas un bouton, et le prétendre tromperait. */
function fenetre(page: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const vues = new Set([1, 2, total - 1, total, page - 1, page, page + 1]);
  const nums = [...vues].filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
  const sortie: (number | "…")[] = [];
  nums.forEach((n, i) => {
    if (i > 0 && n - nums[i - 1] > 1) sortie.push("…");
    sortie.push(n);
  });
  return sortie;
}

function VueProjets({ projets, nomenclature, page, pages, retenues, onPage, recherche,
                      onEnregistre, onErreur, onNomme, onRecharger }: {
  // « projets » n'est plus le relevé entier mais LA PAGE, déjà triée et filtrée
  // par la base. Le nombre de pages et celui des lignes retenues viennent de
  // là aussi : l'écran ne les déduit plus de ce qu'il a sous la main, puisqu'il
  // n'a justement plus tout sous la main.
  projets: Projet[]; nomenclature: Referentiels | null;
  page: number; pages: number; retenues: number; onPage: (n: number) => void;
  // Le texte cherché ne sert plus qu'à l'écrire dans le message « rien trouvé » :
  // le filtrage, lui, est fait en base.
  recherche: string;
  // ON NE RECHARGE PLUS RIEN APRÈS UN ENREGISTREMENT. L'écran rappelait les
  // seize mille huit cents lignes et les six mille libellés à arbitrer à
  // chaque description saisie : vingt secondes d'attente pour une phrase
  // tapée, et le travail en devenait décourageant. Le serveur renvoie
  // maintenant la ligne écrite, et l'écran la remplace sur place.
  onEnregistre: (ligne: ProjetFiche, nouveau: boolean) => void;
  onErreur: (t: string) => void;
  onNomme: (t: string) => Promise<void>;
  onRecharger: () => Promise<void>;
}) {
  // « null » = fermé, « "nouveau" » = ajout, un projet = correction.
  const [edite, setEdite] = useState<ProjetFiche | "nouveau" | null>(null);
  // Un nom en cours d'enregistrement, et le refus éventuel du serveur – dit
  // au-dessus du tableau, là où l'on regarde, et non en tête de page.
  const [occupe, setOccupe] = useState(false);
  const [refusNom, setRefusNom] = useState<string | null>(null);
  // La dernière ligne supprimée, le temps de pouvoir la rétablir.
  const [suppression, setSuppression] = useState<Suppression | null>(null);

  const nommer = async (p: Projet, role: "entreprise" | "parent", nom: string) => {
    setOccupe(true); setRefusNom(null);
    try {
      const r = await fetch(`${API_BASE}/fdi/projets/${p.id}/nom`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ nom, role }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || "Nom refusé.");
      await onNomme(messageNom(d));
    } catch (e: unknown) {
      setRefusNom(e instanceof Error ? e.message : "Nom refusé.");
    } finally { setOccupe(false); }
  };

  const supprimer = async (p: Projet) => {
    setOccupe(true); setRefusNom(null); setSuppression(null);
    try {
      const trace = await supprimerLigne("projets", p.id);
      setSuppression({ trace, quoi: `« ${p.entreprise ?? p.entreprise_brut ?? "–"} », ${p.periode}`
        + (p.destination ? `, ${p.destination}` : "") });
      await onRecharger();
    } catch (e: unknown) {
      setRefusNom(e instanceof Error ? e.message : "Suppression impossible.");
    } finally { setOccupe(false); }
  };
  // La ligne dont on attend le détail. Le crayon montre son attente à la place
  // du reste : la fiche ne s'ouvre pas à moitié remplie.
  const [ouverture, setOuverture] = useState<number | null>(null);

  const ouvrir = async (id: number) => {
    setOuverture(id);
    try {
      const r = await fetch(`${API_BASE}/fdi/projets/${id}`, { headers: await authHeaders() });
      if (!r.ok) throw new Error();
      setEdite(await r.json());
    } catch { onErreur("Ligne illisible : le serveur n'a pas répondu."); }
    finally { setOuverture(null); }
  };
  const [survol, setSurvol] = useState<number | null>(null);

  // La page reçue EST la page à montrer : plus de découpage ici.
  const courante = Math.min(page, pages);
  const visibles = projets;

  return (
    <Carte
      titre="Projets annoncés"
      extra={
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
          {/* Le décompte vient du serveur : l'écran n'a que quinze lignes en
              main et ne peut plus le déduire de ce qu'il tient. */}
          <Compteur n={retenues} mot="ligne" couleur="var(--bleu)" />
          {/* Le « + » des autres modules : un carré bleu, le libellé en infobulle. */}
          <BoutonPrincipal onClick={() => setEdite("nouveau")}>Ajouter un projet</BoutonPrincipal>
        </span>
      }
    >
      {/* Hors du tableau : supprimer la seule ligne d'une recherche vide la
          page, et l'avis – avec son « Rétablir » – doit rester. */}
      {refusNom && <div style={{ marginBottom: 12 }}><Avis ton="erreur">{refusNom}</Avis></div>}
      {suppression && (
        <div style={{ marginBottom: 12 }}>
          <AvisSuppression suppression={suppression}
            onRetablie={() => { setSuppression(null); onNomme("Ligne rétablie."); }}
            onErreur={t => { setSuppression(null); setRefusNom(t); }} />
        </div>
      )}
      {projets.length === 0 ? (
        <p style={{ fontSize: 13, color: "var(--gris)", textAlign: "center", padding: "34px 0" }}>
          {recherche ? `Aucun projet ne correspond à « ${recherche} ».` : "Aucun projet importé."}
        </p>
      ) : (
        <>
        {/* La même navigation en haut. Les deux barres lisent et écrivent le
            MÊME état : il n'y a rien à synchroniser, il n'y a qu'une vérité. */}
        <Navigation courante={courante} pages={pages} onPage={onPage} marge={0} bas={14} />
        <div style={{ border: "1px solid rgb(var(--encre-rgb) / 0.10)", borderRadius: 6, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={TH}>Période</th>
                  {/* Dans l'ordre des colonnes de fDi – « Parent company »
                      puis « Investing company » : la page se vérifie ligne à
                      ligne contre la source, sans chercher où est quoi. */}
                  <th style={TH}>Mère</th>
                  <th style={TH}>Entreprise</th>
                  <th style={TH}>Origine</th>
                  <th style={TH}>Destination</th>
                  <th style={TH}>Secteur</th>
                  <th style={TH}>Activité</th>
                  <th style={TH}>Type</th>
                  <th style={{ ...TH, textAlign: "right" }}>Capex (M$)</th>
                  <th style={{ ...TH, textAlign: "right" }}>Emplois</th>
                  {/* Collée à droite : la table est plus large que l'écran, et
                      une action qu'il faut aller chercher au défilement n'est
                      pas une action, c'est un obstacle. */}
                  <th style={{ ...TH, width: 1, position: "sticky", right: 0, top: 0, zIndex: 2 }}></th>
                </tr>
              </thead>
              <tbody>
                {visibles.map(p => (
                  <tr key={p.id}
                    onMouseEnter={() => setSurvol(p.id)}
                    onMouseLeave={() => setSurvol(s => (s === p.id ? null : s))}
                    // Le focus clavier vaut survol : sans cela le bouton
                    // resterait invisible pour qui n'emploie pas la souris.
                    onFocus={() => setSurvol(p.id)}
                    style={{ background: survol === p.id
                      ? "var(--fond-creux)" : undefined }}>
                    <td style={{ ...TD, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{p.periode}</td>
                    {/* Les deux noms se corrigent sur place : survol souligné,
                        clic, nouveau nom, Entrée. Un nom encore coupé par la
                        source reste en orange – il reste à trancher. */}
                    <td style={TD}>
                      <NomModifiable nom={p.parent} brut={p.parent_brut}
                        aTrancher={p.parent_a_trancher} occupe={occupe}
                        onValider={nom => nommer(p, "parent", nom)} />
                    </td>
                    <td style={TD}>
                      <NomModifiable nom={p.entreprise} brut={p.entreprise_brut} gras
                        aTrancher={p.statut_entreprise !== "resolu"} occupe={occupe}
                        onValider={nom => nommer(p, "entreprise", nom)} />
                    </td>
                    <td style={{ ...TD, whiteSpace: "nowrap" }}>
                      <Pays nom={p.source} resolu={p.source_resolue} />
                    </td>
                    <td style={{ ...TD, whiteSpace: "nowrap" }}>
                      <Pays nom={p.destination} resolu={p.destination_resolue} />
                    </td>
                    <td style={TD}>
                      <span style={{ display: "flex", flexDirection: "column", gap: 1 }}>
                        <span>{p.secteur ?? "–"}</span>
                        <span style={{ fontSize: 11, color: "var(--gris)" }}>{p.sous_secteur ?? ""}</span>
                      </span>
                    </td>
                    <td style={TD}>{p.activite ?? "–"}</td>
                    <td style={{ ...TD, whiteSpace: "nowrap" }}>{p.type_projet ?? "–"}</td>
                    <td style={{ ...TD, textAlign: "right" }}>
                      <Valeur v={p.capex_musd} estime={p.capex_estime} />
                    </td>
                    <td style={{ ...TD, textAlign: "right" }}>
                      <Valeur v={p.emplois} estime={p.emplois_estime} />
                    </td>
                    <td style={{
                      ...TD, textAlign: "right", whiteSpace: "nowrap", width: 1,
                      position: "sticky", right: 0, zIndex: 1,
                      // Opaque, sinon les colonnes défilent en transparence dessous.
                      background: survol === p.id
                        ? "var(--fond-creux)" : "var(--carte)",
                    }}>
                      {/* Toujours dans le document, seulement rendu visible au
                          survol : le faire apparaître et disparaître du DOM
                          ferait sauter la largeur de la colonne à chaque ligne
                          parcourue, et le tableau tremblerait sous la souris. */}
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <SupprimerLigne visible={survol === p.id} occupe={occupe}
                        onConfirmer={() => supprimer(p)} />
                      <button type="button" onClick={() => ouvrir(p.id)}
                        disabled={ouverture !== null}
                        title="Corriger cette ligne" aria-label="Corriger cette ligne"
                        style={{
                          ...btnSecondaire, padding: 6, lineHeight: 0, gap: 0,
                          // Un carré de 28 px : la hauteur de 34 de la brique l'étirerait.
                          height: "auto", borderRadius: 6,
                          opacity: survol === p.id || ouverture === p.id ? 1 : 0,
                          transition: "opacity 0.12s",
                        }}>
                        {ouverture === p.id
                          ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />
                          : <Pencil size={14} />}
                      </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      {edite && (
        <FormulaireLigne
          titre={edite === "nouveau" ? "Ajouter un projet" : "Corriger la ligne"}
          nomenclature={nomenclature}
          valeurs={edite === "nouveau" ? LIGNE_VIDE : {
            date: edite.brut.date, parent: edite.brut.parent ?? "",
            entreprise: edite.brut.entreprise ?? "", source: edite.brut.source ?? "",
            dest: edite.brut.dest ?? "", secteur: edite.brut.secteur ?? "",
            sous_secteur: edite.brut.sous_secteur ?? "", activite: edite.brut.activite ?? "",
            type: edite.brut.type ?? "", capex: edite.brut.capex, emplois: edite.brut.emplois,
          }}
          verrous={edite === "nouveau" ? [] : edite.champs_verrouilles}
          ids={edite === "nouveau" ? undefined : edite.ids}
          // Le tableau affiche le nom ARBITRÉ, le formulaire le libellé que fDi
          // a écrit : « Attijariwafa Bank … » d'un côté, « Attijariwafa Bank
          // Egypt » de l'autre. Sans ce rappel, l'écart passe pour une erreur.
          notes={edite === "nouveau" || !edite.entreprise
            || edite.entreprise === (edite.brut.entreprise ?? "") ? undefined : {
            entreprise: <>Rattachée à <strong style={{ color: "var(--gris-fort)" }}>{edite.entreprise}</strong>,
              le nom que le tableau affiche. Ce champ-ci porte le libellé du relevé.</>,
          }}
          descriptions={edite === "nouveau" ? undefined
            : { en: edite.description_en ?? "", fr: edite.description_fr ?? "" }}
          onFermer={() => setEdite(null)}
          onEnvoyer={async (v) => {
            const nouveau = edite === "nouveau";
            const r = await fetch(
              nouveau ? `${API_BASE}/fdi/projets` : `${API_BASE}/fdi/projets/${edite.id}`,
              { method: nouveau ? "POST" : "PATCH",
                headers: { "Content-Type": "application/json", ...(await authHeaders()) },
                body: JSON.stringify(v) });
            const corps = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(corps.detail || "Enregistrement impossible.");
            // Les avertissements laissent le formulaire ouvert : la ligne est
            // écrite, mais l'utilisateur doit voir ce qui n'a pas été rattaché
            // pendant qu'il a encore le texte fautif sous les yeux.
            const alertes: string[] = corps.avertissements ?? [];
            // La ligne écrite revient avec la réponse : on la pose à sa place
            // dans le tableau, sans rappeler les seize mille autres.
            onEnregistre(corps.ligne as ProjetFiche, nouveau);
            if (!nouveau) setEdite(corps.ligne as ProjetFiche);
            return alertes.length ? alertes : null;
          }}
        />
      )}

      <Navigation courante={courante} pages={pages} onPage={onPage} marge={16} />
    </Carte>
  );
}

/** La navigation entre pages, et le saut direct à l'une d'elles.
 *
 *  Sur huit cents pages, atteindre la 540 de proche en proche n'est pas une
 *  navigation, c'est un renoncement. La case de saut est donc l'outil principal
 *  et les numéros ne servent plus qu'au voisinage immédiat.
 *
 *  Le composant ne garde AUCUN état de page : il reçoit la page courante et
 *  rend la nouvelle. Deux barres affichées ensemble lisent donc la même valeur
 *  et ne peuvent pas diverger – il n'y a rien à synchroniser. */
function Navigation({ courante, pages, onPage, marge = 16, bas = 0 }: {
  courante: number; pages: number; onPage: (n: number) => void;
  marge?: number; bas?: number;
}) {
  const [saut, setSaut] = useState("");
  if (pages <= 1) return null;

  const aller = () => {
    const n = parseInt(saut, 10);
    if (!Number.isFinite(n)) return;
    // On borne au lieu de refuser : taper 900 sur 800 pages veut dire « la
    // dernière », et renvoyer une erreur pour cela serait de la pédanterie.
    onPage(Math.min(Math.max(n, 1), pages));
    setSaut("");
  };

  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center",
      gap: 6, flexWrap: "wrap", marginTop: marge, marginBottom: bas }}>
      <BoutonPage onClick={() => onPage(courante - 1)} inactif={courante === 1} titre="Page précédente">
        <ChevronLeft size={14} />
      </BoutonPage>
      {fenetre(courante, pages).map((n, i) =>
        n === "…" ? (
          <span key={`e${i}`} style={{ fontSize: 12, color: "var(--gris)", padding: "0 2px" }}>…</span>
        ) : (
          <BoutonPage key={n} onClick={() => onPage(n)} actif={n === courante} titre={`Page ${n}`}>
            {n}
          </BoutonPage>
        )
      )}
      <BoutonPage onClick={() => onPage(courante + 1)} inactif={courante === pages} titre="Page suivante">
        <ChevronRight size={14} />
      </BoutonPage>

      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, marginLeft: 10 }}>
        <label htmlFor={`saut-${bas}`} style={{ fontSize: 12, color: "var(--gris)" }}>
          Aller à
        </label>
        <input
          id={`saut-${bas}`} value={saut} inputMode="numeric"
          placeholder={String(courante)}
          onChange={e => setSaut(e.target.value.replace(/\D/g, "").slice(0, 5))}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); aller(); } }}
          style={{ ...IS, width: 68, padding: "6px 8px", fontSize: 12.5,
            textAlign: "center", fontVariantNumeric: "tabular-nums" }}
        />
        <button type="button" onClick={aller} disabled={!saut}
          title={`Aller à la page indiquée (1 à ${pages})`}
          style={{ ...btnSecondaire, padding: "6px 12px", fontSize: 12, height: 30, borderRadius: 6,
            opacity: saut ? 1 : 0.45, cursor: saut ? "pointer" : "default" }}>
          OK
        </button>
        <span style={{ fontSize: 12, color: "var(--gris)", whiteSpace: "nowrap" }}>
          sur {pages}
        </span>
      </span>
    </div>
  );
}

/** Un pas de navigation. Désactivé, il reste visible mais ne réagit plus : le
    faire disparaître déplacerait les autres boutons sous le curseur. */
function BoutonPage({ children, onClick, actif, inactif, titre }: {
  children: React.ReactNode; onClick: () => void; actif?: boolean; inactif?: boolean; titre?: string;
}) {
  return (
    <button
      type="button" onClick={onClick} disabled={inactif} title={titre}
      aria-current={actif ? "page" : undefined}
      style={{
        minWidth: 30, height: 30, padding: "0 8px", borderRadius: 6, cursor: inactif ? "default" : "pointer",
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        fontSize: 12, fontWeight: actif ? 800 : 600, fontVariantNumeric: "tabular-nums",
        border: `1px solid ${actif ? "var(--bleu)" : "var(--bordure)"}`,
        background: actif ? "color-mix(in srgb, var(--bleu) 10%, transparent)" : "transparent",
        color: inactif ? "var(--gris)" : actif ? "var(--bleu)" : "var(--gris-fort)",
        opacity: inactif ? 0.45 : 1,
      }}
    >{children}</button>
  );
}

// ── Vue 2 : les entreprises à arbitrer ────────────────────────────────────────
//
// UNE FILE QUI SE TRAITE AU CLAVIER. Pour chaque libellé tronqué, le champ
// arrive pré-rempli du nom complet que le serveur propose (API Claude, d'après
// la société mère, les pays, les secteurs et les dates) ; Entrée valide et le
// curseur passe au libellé suivant. Corriger, c'est taper par-dessus avant
// Entrée. Rien n'est rattaché sans cette validation.
//
// Les propositions marquées « sûre » se valident aussi d'un coup, page par
// page. Les autres disent qu'elles sont à vérifier : c'est dans fDi qu'on
// tranche alors, comme avant.
//
// Les propositions se calculent la première fois qu'un libellé paraît à
// l'écran, puis restent en base ; la page suivante est préparée pendant qu'on
// travaille sur celle-ci, si bien qu'on n'attend presque jamais.

// Les lignes d'un libellé montrées d'emblée ; les autres se déplient.
const PUCES_VISIBLES = 12;
const estSenegal = (p: Groupe["projets"][number]) => p.destination === "Sénégal" || p.origine === "Sénégal";

const CONFIANCE: Record<Proposition["confiance"], { mot: string; couleur: string }> = {
  haute:   { mot: "Proposition sûre", couleur: "var(--vert)" },
  moyenne: { mot: "Proposition probable, à vérifier", couleur: "var(--orange)" },
  basse:   { mot: "Proposition incertaine, à vérifier dans fDi", couleur: "var(--orange)" },
};

function VueEntreprises({ groupes, libelles, libellesSenegal, ordre, onOrdre, propositionsActives,
                          page, pages, onPage, onFait, annonce }: {
  // « groupes » est LA PAGE des libellés à trancher, pas la file entière.
  // Deux mille huit cents libellés portant six mille projets faisaient un
  // méga-octet à chaque ouverture, pour vingt lignes lues.
  groupes: Groupe[]; libelles: number; libellesSenegal: number;
  ordre: "senegal" | "projets"; onOrdre: (o: "senegal" | "projets") => void;
  propositionsActives: boolean;
  page: number; pages: number; onPage: (n: number) => void;
  onFait: (t: string) => Promise<void> | void;
  /** Le compte rendu de la dernière décision. Il s'écrit à la suite du
      compteur : en bandeau au-dessus de la page, il décalait toute la file à
      chaque Entrée, puis encore quatre secondes plus tard en disparaissant. */
  annonce?: string | null;
}) {
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // Les projets ÉCARTÉS de la décision en cours, par libellé. On mémorise les
  // exclus plutôt que les retenus : sans rien cocher, la décision vaut pour
  // tout le libellé – c'est le cas courant, et il doit rester le plus simple.
  const [exclus, setExclus] = useState<Record<string, number[]>>({});
  const [remise, setRemise] = useState<"repos" | "demande" | "encours">("repos");
  const [lot, setLot] = useState<"repos" | "demande" | "encours">("repos");
  // Les libellés dont on a déplié toutes les lignes.
  const [deplies, setDeplies] = useState<Record<string, true>>({});

  // Les propositions arrivées APRÈS la page (celles qu'il a fallu calculer),
  // et celles qu'on attend encore.
  const [recues, setRecues] = useState<Record<string, Proposition>>({});
  const [attendues, setAttendues] = useState<Record<string, true>>({});
  const [avisPropositions, setAvisPropositions] = useState<string | null>(null);
  // Ce qui a déjà été demandé au serveur, pour ne jamais le redemander : la
  // page se recharge après chaque décision, et la suivante est préparée
  // pendant qu'on travaille.
  const demandees = useRef(new Set<string>());
  const champs = useRef<Record<string, HTMLInputElement | null>>({});
  // Après une décision, le champ à reprendre : celui qui occupe désormais la
  // place du libellé tranché.
  const aReprendre = useRef<number | null>(null);

  const proposition = (g: Groupe): Proposition | null => recues[g.brut] ?? g.proposition;
  // Les lignes d'un libellé, celles du Sénégal en tête : c'est pour elles
  // qu'il est classé là, et elles doivent se voir sans déplier.
  const lignesDe = (g: Groupe) => !g.senegal ? g.projets
    : [...g.projets].sort((a, b) => Number(estSenegal(b)) - Number(estSenegal(a)));
  const valeur = (g: Groupe) => saisies[g.brut] ?? proposition(g)?.nom ?? "";

  const retenus = (g: Groupe) => {
    const hors = exclus[g.brut] ?? [];
    return g.projets.filter(p => !hors.includes(p.id)).map(p => p.id);
  };

  // ── Les propositions qui manquent : celles de la page, puis de la suivante ──
  const demander = useCallback(async (bruts: string[]): Promise<Record<string, Proposition>> => {
    const neufs = bruts.filter(b => !demandees.current.has(b));
    if (!neufs.length) return {};
    neufs.forEach(b => demandees.current.add(b));
    const r = await fetch(`${API_BASE}/fdi/arbitrage/propositions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({ bruts: neufs }),
    });
    if (!r.ok) {
      // Rien n'est retenu de cet échec : la prochaine ouverture redemandera.
      neufs.forEach(b => demandees.current.delete(b));
      const d = await r.json().catch(() => ({}));
      throw new Error(d.detail || `Propositions indisponibles (HTTP ${r.status}).`);
    }
    return (await r.json()).propositions ?? {};
  }, []);

  useEffect(() => {
    if (!propositionsActives) return;
    let vivant = true;
    const manquantes = groupes
      .filter(g => g.tronque && !g.proposition && !demandees.current.has(g.brut))
      .map(g => g.brut);
    (async () => {
      if (manquantes.length) {
        setAttendues(a => ({ ...a, ...Object.fromEntries(manquantes.map(b => [b, true as const])) }));
        try {
          const p = await demander(manquantes);
          if (vivant) { setRecues(r => ({ ...r, ...p })); setAvisPropositions(null); }
        } catch (e: unknown) {
          if (vivant) setAvisPropositions(e instanceof Error ? e.message : "Propositions indisponibles.");
          return;
        } finally {
          if (vivant) setAttendues(a => {
            const s = { ...a }; manquantes.forEach(b => delete s[b]); return s;
          });
        }
      }
      // La page suivante telle qu'elle est MAINTENANT : chaque décision fait
      // remonter des libellés, et ce sont eux qu'il faut préparer.
      if (!vivant || page >= pages) return;
      const r = await fetch(`${API_BASE}/fdi/arbitrage?page=${page + 1}&par_page=${PAR_PAGE_ARB}&ordre=${ordre}`)
        .catch(() => null);
      if (!r?.ok || !vivant) return;
      const suivante: Groupe[] = (await r.json()).groupes ?? [];
      await demander(suivante.filter(g => g.tronque && !g.proposition).map(g => g.brut)).catch(() => {});
    })();
    return () => { vivant = false; };
  }, [groupes, propositionsActives, page, pages, ordre, demander]);

  // À l'ouverture de la file, et à chaque page ou ordre choisi, le curseur se
  // pose sur le premier libellé : on peut valider sans toucher la souris.
  // Déclaré AVANT l'effet qui suit, qui s'en sert dès le premier rendu.
  useEffect(() => { aReprendre.current = 0; }, [page, ordre]);

  // Le curseur reprend où la décision l'a laissé.
  useEffect(() => {
    const i = aReprendre.current;
    if (i == null) return;
    aReprendre.current = null;
    const cible = groupes[Math.min(i, groupes.length - 1)];
    if (cible) champs.current[cible.brut]?.focus();
  }, [groupes]);

  const trancher = async (g: Groupe, corps: Record<string, unknown>, rang: number) => {
    const ids = retenus(g);
    if (ids.length === 0) { setErreur("Aucun projet retenu : cocher au moins une ligne."); return; }
    setEnvoi(g.brut); setErreur(null);
    try {
      const r = await fetch(`${API_BASE}/fdi/arbitrage`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        // Décision entière : on n'envoie pas de liste, et le serveur pose
        // l'alias. Décision partielle : la liste dit lesquels, et le serveur
        // s'abstient d'écrire une mémoire qui vaudrait pour les autres.
        body: JSON.stringify({ brut: g.brut, ...corps,
          ...(ids.length < g.projets.length ? { projets: ids } : {}) }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.detail || `Refusé (HTTP ${r.status}).`);
      }
      const d = await r.json();
      setExclus(x => { const s = { ...x }; delete s[g.brut]; return s; });
      setSaisies(x => { const s = { ...x }; delete s[g.brut]; return s; });
      aReprendre.current = rang;
      await onFait(`${d.projets_rattaches} projet${d.projets_rattaches > 1 ? "s" : ""} rattaché${d.projets_rattaches > 1 ? "s" : ""}.`
        + (d.restants > 0 ? ` ${d.restants} restent à trancher sous ce libellé.` : ""));
    } catch (e: unknown) {
      setErreur(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally { setEnvoi(null); }
  };

  // Les propositions sûres que l'humain n'a ni retouchées ni restreintes à
  // une partie des projets : celles-là, et elles seules, partent en lot.
  const sures = groupes.filter(g => {
    const p = proposition(g);
    return g.tronque && !!p?.nom && p.confiance === "haute" && valeur(g) === p.nom
      && !(exclus[g.brut]?.length);
  });

  const validerLot = async () => {
    setLot("encours"); setErreur(null);
    try {
      const r = await fetch(`${API_BASE}/fdi/arbitrage/lot`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ decisions: sures.map(g => ({ brut: g.brut, nom: valeur(g) })) }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.detail || `Refusé (HTTP ${r.status}).`);
      }
      const d = await r.json();
      if (d.refus?.length) {
        setErreur(`${d.refus.length} nom${d.refus.length > 1 ? "s" : ""} non validé${d.refus.length > 1 ? "s" : ""} : `
          + d.refus.map((x: { brut: string; motif: string }) => `« ${x.brut} » (${x.motif})`).join(", "));
      }
      await onFait(`${d.libelles} libellé${d.libelles > 1 ? "s" : ""} nommé${d.libelles > 1 ? "s" : ""}, `
        + `${d.projets_rattaches} projet${d.projets_rattaches > 1 ? "s" : ""} rattaché${d.projets_rattaches > 1 ? "s" : ""}.`);
    } catch (e: unknown) {
      setErreur(e instanceof Error ? e.message : "Validation impossible.");
    } finally { setLot("repos"); }
  };

  const reinitialiser = async () => {
    setRemise("encours"); setErreur(null);
    try {
      const r = await fetch(`${API_BASE}/fdi/arbitrage/reinitialiser`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({}),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.detail || `Refusé (HTTP ${r.status}).`);
      }
      const d = await r.json();
      setExclus({}); setSaisies({});
      await onFait(`${d.libelles_repris} libellé${d.libelles_repris > 1 ? "s" : ""} remis en arbitrage – ${d.a_arbitrer.toLocaleString("fr-FR")} projets à trancher.`);
    } catch (e: unknown) {
      setErreur(e instanceof Error ? e.message : "Remise à zéro impossible.");
    } finally { setRemise("repos"); }
  };

  // La remise à zéro doit rester atteignable QUAND IL N'Y A PLUS RIEN À
  // ARBITRER : c'est précisément à ce moment-là qu'on s'aperçoit d'une erreur
  // de méthode et qu'on veut tout reprendre.
  const boutonRemise = (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      {remise === "demande" && (
        <span style={{ fontSize: 11.5, color: "var(--gris)" }}>
          Tous les arbitrages seront à refaire. Les descriptions et les corrections de ligne ne bougent pas.
        </span>
      )}
      <button
        disabled={remise === "encours"}
        onClick={() => (remise === "demande" ? reinitialiser() : setRemise("demande"))}
        onBlur={() => remise === "demande" && setRemise("repos")}
        title="Renvoyer tous les libellés tronqués en arbitrage"
        style={{ ...btnSecondaire, padding: "6px 13px", fontSize: 12,
          color: remise === "demande" ? "var(--orange)" : "var(--encre)",
          borderColor: remise === "demande" ? "var(--orange)" : "var(--bordure-forte)",
          fontWeight: remise === "demande" ? 700 : 600 }}>
        {remise === "encours" ? "Remise à zéro…" : remise === "demande" ? "Confirmer" : "Tout reprendre"}
      </button>
    </span>
  );

  if (groupes.length === 0) {
    return (
      <Carte titre="Entreprises" extra={boutonRemise}>
        {erreur && <div style={{ marginBottom: 14 }}><Avis ton="erreur">{erreur}</Avis></div>}
        <p style={{ fontSize: 13, color: "var(--gris)", textAlign: "center", padding: "34px 0" }}>
          Rien à arbitrer : toutes les entreprises des projets importés portent un nom complet.
        </p>
      </Carte>
    );
  }

  return (
    <Carte titre="Entreprises à arbitrer" extra={boutonRemise}>
      {erreur && <div style={{ marginBottom: 14 }}><Avis ton="erreur">{erreur}</Avis></div>}
      {avisPropositions && <div style={{ marginBottom: 14 }}><Avis ton="info">{avisPropositions}</Avis></div>}

      {/* Le nombre annoncé est celui de TOUTE la file, pas de la page : tourner
          une page ne doit pas donner l'illusion que le travail a fondu. */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <Compteur n={libelles} mot="libellé" couleur="var(--orange)" />
        <span style={{ fontSize: 12, color: "var(--gris)" }}>
          restent à trancher{libellesSenegal > 0 ? `, dont ${libellesSenegal.toLocaleString("fr-FR")} liés au Sénégal` : ""}.
        </span>
        {annonce && <span role="status" style={{ fontSize: 12, color: "var(--vert)", fontWeight: 600 }}>{annonce}</span>}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 4 }}>
        <Segments
          options={[
            { v: "senegal" as const, l: "Sénégal d'abord" },
            { v: "projets" as const, l: "Par nombre de projets" },
          ]}
          value={ordre} onChange={onOrdre}
        />
        {sures.length > 0 && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            {lot === "demande" && (
              <span style={{ fontSize: 11.5, color: "var(--gris)" }}>
                {sures.length > 1 ? "Chaque nom sera rattaché à tous les projets de son libellé."
                  : "Le nom sera rattaché à tous les projets de son libellé."}
              </span>
            )}
            <button
              disabled={lot === "encours"}
              onClick={() => (lot === "demande" ? validerLot() : setLot("demande"))}
              onBlur={() => lot === "demande" && setLot("repos")}
              style={{ ...btnSecondaire, padding: "6px 13px", fontSize: 12,
                color: lot === "demande" ? "var(--vert)" : "var(--encre)",
                borderColor: lot === "demande" ? "var(--vert)" : "var(--bordure-forte)",
                fontWeight: lot === "demande" ? 700 : 600 }}>
              {lot === "encours" ? "Validation…"
                : lot === "demande" ? (sures.length > 1 ? `Confirmer les ${sures.length} noms` : "Confirmer ce nom")
                : sures.length > 1 ? `Valider les ${sures.length} propositions sûres` : "Valider la proposition sûre"}
            </button>
          </span>
        )}
      </div>
      {!propositionsActives && (
        <p style={{ fontSize: 11.5, color: "var(--gris)", margin: "8px 0 0" }}>
          Propositions automatiques désactivées : l&apos;assistant IA n&apos;est pas configuré sur ce serveur.
        </p>
      )}

      <Navigation courante={page} pages={pages} onPage={onPage} marge={10} bas={14} />
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {groupes.map((g, rang) => {
          const prop = proposition(g);
          const v = valeur(g);
          const occupe = envoi === g.brut;
          const origine: React.ReactNode =
            attendues[g.brut] ? "Proposition en cours…"
            : prop?.nom && v === prop.nom ? (
              <>
                <span style={{ color: CONFIANCE[prop.confiance].couleur, fontWeight: 700 }}>{CONFIANCE[prop.confiance].mot}</span>
                {prop.indice ? ` – ${prop.indice}` : ""}
              </>
            ) : prop?.nom ? (
              <>
                {"Proposition : "}
                <button type="button" tabIndex={-1}
                  onClick={() => { setSaisies(s => { const x = { ...s }; delete x[g.brut]; return x; }); champs.current[g.brut]?.focus(); }}
                  title="Remettre la proposition dans le champ"
                  style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit",
                    fontSize: 11.5, color: "var(--bleu)", fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 2 }}>
                  {prop.nom}
                </button>
              </>
            ) : prop && g.tronque ? "Aucune proposition : le nom est à chercher dans fDi."
            : null;
          return (
            <div key={g.brut} style={{ border: "1px solid var(--bordure)", borderRadius: 6, padding: "14px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: "var(--encre)" }}>{g.brut}</span>
                {g.tronque && <Pastille couleur="var(--orange)" titre="Nom coupé par la source">tronqué</Pastille>}
                {g.senegal && <Pastille couleur="var(--bleu)" titre="Un projet au moins vient du Sénégal ou y va">Sénégal</Pastille>}
                <Compteur n={g.nb_projets} mot="projet" couleur="var(--violet)" />
              </div>

              {/* LE CHAMP D'ABORD, LE CONTEXTE ENSUITE. On lit le libellé, la
                  proposition, et l'on valide ; le contexte ne sert qu'à juger
                  une proposition douteuse. Entrée valide et passe au libellé
                  suivant ; Tab y passe sans valider. Les puces et les candidats
                  sortent de l'ordre de tabulation : on va de champ en champ. */}
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <input
                  ref={el => { champs.current[g.brut] = el; }}
                  value={v}
                  onChange={e => setSaisies(s => ({ ...s, [g.brut]: e.target.value }))}
                  onKeyDown={e => {
                    if (e.key === "Enter" && v.trim() && !occupe) {
                      e.preventDefault();
                      trancher(g, { mode: "nommer", nom: v }, rang);
                    }
                  }}
                  placeholder="Nom complet de l'entreprise…"
                  aria-label={`Nom complet pour « ${g.brut} »`}
                  // Jamais `undefined` : React 19 écrit alors une chaîne vide
                  // dans border-color, ce qui efface la couleur posée par
                  // `border` – la bordure retombe sur la couleur du texte.
                  style={{ ...IS, flex: 1, minWidth: 240,
                    borderColor: prop?.nom && v === prop.nom
                      ? `color-mix(in srgb, ${CONFIANCE[prop.confiance].couleur} 45%, transparent)`
                      : "var(--bordure-forte)" }}
                />
                <button
                  disabled={occupe || !v.trim()} tabIndex={-1}
                  onClick={() => trancher(g, { mode: "nommer", nom: v }, rang)}
                  style={{ ...btnPrincipal(true), opacity: occupe || !v.trim() ? 0.5 : 1 }}>
                  {occupe ? "Enregistrement…" : "Confirmer"}
                </button>
              </div>

              {/* D'où vient ce qui est dans le champ. */}
              {origine && (
                <p style={{ fontSize: 11.5, margin: "7px 0 0", color: "var(--gris)", lineHeight: 1.55 }}>{origine}</p>
              )}

              <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--filet)" }}>
                {g.meres.length > 0 && (
                  <p style={{ fontSize: 12, color: "var(--gris-fort)", margin: "0 0 10px" }}>
                    Société mère : <span style={{ color: "var(--encre)", fontWeight: 600 }}>{g.meres.join(" · ")}</span>
                  </p>
                )}

                {g.candidats.length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                    <span style={{ fontSize: 11.5, color: "var(--gris)" }}>Déjà connu :</span>
                    {g.candidats.map(c => (
                      <button key={c.id} disabled={occupe} tabIndex={-1}
                        onClick={() => trancher(g, { mode: "rattacher", entreprise_id: c.id }, rang)}
                        title={c.origine === "memoire" ? "Ce texte a déjà été tranché ainsi" : "Le nom commence par ce texte"}
                        style={{ ...btnSecondaire, padding: "6px 12px", fontSize: 12,
                          borderColor: c.origine === "memoire" ? "rgb(var(--bleu-rgb) / 0.35)" : "var(--bordure-forte)" }}>
                        {c.nom}
                      </button>
                    ))}
                  </div>
                )}

                {/* Le contexte : sans lui, impossible de deviner de quelle
                    entreprise il s'agit. Chaque ligne se décoche, et la
                    décision ne portera que sur celles qui restent allumées.
                    Douze à l'écran : un libellé en porte jusqu'à cent vingt,
                    et les dérouler tous repoussait la carte suivante d'un
                    écran entier. */}
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 7 }}>
                  <span style={{ fontSize: 11.5, color: "var(--gris)" }}>
                    {(() => {
                      const n = retenus(g).length;
                      return n === g.projets.length
                        ? "Ces lignes portent le même texte – décocher celles qui désignent une autre entreprise :"
                        : `Décision sur ${n} ligne${n > 1 ? "s" : ""} ; les ${g.projets.length - n} autres resteront à trancher.`;
                    })()}
                  </span>
                  {(exclus[g.brut]?.length ?? 0) > 0 && (
                    <button onClick={() => setExclus(x => { const s = { ...x }; delete s[g.brut]; return s; })}
                      style={{ ...btnSecondaire, padding: "2px 9px", fontSize: 11, height: "auto", borderRadius: 6 }}>Tout recocher</button>
                  )}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {(deplies[g.brut] ? lignesDe(g) : lignesDe(g).slice(0, PUCES_VISIBLES)).map(p => {
                    const pris = !(exclus[g.brut] ?? []).includes(p.id);
                    return (
                      <button key={p.id} type="button" aria-pressed={pris} tabIndex={-1}
                        onClick={() => setExclus(x => {
                          const hors = x[g.brut] ?? [];
                          return { ...x, [g.brut]: pris ? [...hors, p.id] : hors.filter(i => i !== p.id) };
                        })}
                        title={pris ? "Retirer cette ligne de la décision" : "Remettre cette ligne dans la décision"}
                        style={{ fontFamily: "inherit", cursor: "pointer", textAlign: "left",
                          fontSize: 11, color: pris ? "var(--gris-fort)" : "var(--gris)",
                          background: pris ? "var(--carte-douce)" : "transparent",
                          border: `1px solid ${pris ? "var(--filet)" : "var(--bordure)"}`,
                          borderRadius: 6, padding: "3px 9px", whiteSpace: "nowrap",
                          opacity: pris ? 1 : 0.5, textDecoration: pris ? "none" : "line-through" }}>
                        <b style={{ fontWeight: 700, color: pris ? "var(--encre)" : "inherit" }}>{p.destination ?? "?"}</b>
                        {" · "}{p.periode} · {p.secteur ?? "?"}
                        {p.capex_musd != null ? ` · ${nf.format(p.capex_musd)} M$` : ""}
                        {p.type ? ` · ${p.type}` : ""}
                      </button>
                    );
                  })}
                  {!deplies[g.brut] && g.projets.length > PUCES_VISIBLES && (
                    <button type="button" tabIndex={-1}
                      onClick={() => setDeplies(d => ({ ...d, [g.brut]: true }))}
                      style={{ background: "none", border: "none", padding: "3px 4px", cursor: "pointer", fontFamily: "inherit",
                        fontSize: 11.5, color: "var(--bleu)", fontWeight: 600 }}>
                      Afficher les {g.projets.length - PUCES_VISIBLES} autres lignes
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <Navigation courante={page} pages={pages} onPage={onPage} marge={16} />
    </Carte>
  );
}
