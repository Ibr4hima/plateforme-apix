"use client";

// Briques d'interface communes aux pages d'administration « données » :
// cartes, tableaux propres, champs de recherche, compteurs, zone de dépôt.
// Une seule source pour garder Statistiques, IDE (et les suivantes) alignés.

import { useEffect, useRef, useState } from "react";
import { CheckCircle, Search, UploadCloud, X } from "lucide-react";
import { voile } from "@/lib/couleurs";

// ── Jetons ────────────────────────────────────────────────────────────────────
/** La couleur du filet des cartes, isolée du raccourci `border`.
 *
 *  ELLE L'EST À LA SUITE D'UN BOGUE D'AFFICHAGE. `Carte` écrivait
 *  `borderColor: CARTE.border`, c'est-à-dire le RACCOURCI ENTIER
 *  (« 1px solid rgb(…) ») dans une propriété qui n'attend qu'une couleur.
 *  Parce que la valeur contient un `var()`, le navigateur ne peut pas la
 *  refuser à la lecture : il la substitue d'abord, la trouve invalide ensuite,
 *  et applique alors la valeur par défaut de `border-color` – `currentColor`,
 *  donc la couleur du TEXTE. Les cartes n'étaient pas cernées d'un filet à
 *  12 % d'encre mais d'un trait d'encre PLEINE, presque noir, sur les quatre
 *  pages qui emploient ce composant. */
export const FILET_CARTE = "var(--filet-carte)";
export const CARTE: React.CSSProperties = { background: "var(--carte)", border: `1px solid ${FILET_CARTE}`, borderRadius: 6, boxShadow: "var(--ombre-1)" };
export const IS: React.CSSProperties = { background: "var(--carte)", border: "1px solid var(--bordure-forte)", borderRadius: 6, padding: "9px 12px", fontSize: 13, color: "var(--encre)", outline: "none", width: "100%", boxSizing: "border-box", fontFamily: "var(--font-google-sans)" };
// Tableaux : l'en-tête sur un blanc à peine creusé, fermé d'un filet net ; les
// lignes séparées par un filet fin, et qui respirent
export const TH: React.CSSProperties = { padding: "12px 16px", fontSize: 9.5, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--gris-fort)", background: "var(--carte-douce)", textAlign: "left", whiteSpace: "nowrap", borderBottom: "1px solid var(--bordure-forte)", position: "sticky", top: 0, zIndex: 1 };
export const TD: React.CSSProperties = { padding: "13px 16px", fontSize: 12.5, color: "var(--encre)", verticalAlign: "middle", borderTop: "1px solid var(--filet)" };
export const NUM: React.CSSProperties = { fontVariantNumeric: "tabular-nums" };

// Les boutons d'e-Voting (cf. .ds-bouton) : des rectangles aux coins à peine
// adoucis, pleins ou bordés, une ombre fine dessous. Inactif, un bouton pâlit
// sans changer de couleur : on reconnaît encore l'action qu'il attend. La
// hauteur vient du rembourrage (36 et 34 px) et non d'une cote : une page qui
// resserre le rembourrage d'un petit bouton le resserre vraiment.
export const btnPrincipal = (actif: boolean, couleur = "var(--bleu-action)"): React.CSSProperties => ({
  background: couleur, color: "var(--sur-bleu)", border: "1px solid transparent", borderRadius: 6,
  padding: "9px 16px", fontSize: 13, lineHeight: "16px", fontWeight: 600, cursor: actif ? "pointer" : "not-allowed",
  opacity: actif ? 1 : 0.5, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
  fontFamily: "var(--font-google-sans)", whiteSpace: "nowrap", boxShadow: "var(--ombre-bouton)",
  transition: "background-color 0.15s ease-out, opacity 0.15s ease-out",
});
export const btnDanger: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, background: "var(--carte)",
  border: "1px solid rgb(var(--danger-rgb) / 0.35)", color: "var(--danger)", borderRadius: 6, padding: "8px 14px",
  fontSize: 12.5, lineHeight: "16px", fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-google-sans)", whiteSpace: "nowrap",
  boxShadow: "var(--ombre-bouton-borde)",
};
export const btnSecondaire: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, background: "var(--carte)", border: "1px solid var(--bordure-forte)",
  borderRadius: 6, padding: "8px 14px", fontSize: 12.5, lineHeight: "16px", fontWeight: 600, color: "var(--encre)",
  cursor: "pointer", fontFamily: "var(--font-google-sans)", whiteSpace: "nowrap", boxShadow: "var(--ombre-bouton-borde)",
};

// ── Carte de section ──────────────────────────────────────────────────────────
export function Carte({ titre, aide, extra, children, accent, style }: {
  titre?: string; aide?: React.ReactNode; extra?: React.ReactNode; children: React.ReactNode; accent?: string; style?: React.CSSProperties;
}) {
  const c = accent || "var(--bleu)";
  return (
    <div style={{ ...CARTE, borderColor: accent ? `${voile(accent, 33)}` : FILET_CARTE, padding: "22px 26px", ...style }}>
      {/* LE TITRE DE SECTION EST UN TITRE, PAS UNE ÉTIQUETTE. Il était écrit en
          capitales de 10,5 px très espacées et coloré comme un accent – la
          forme d'une étiquette de champ, employée pour nommer un bloc entier.
          À côté d'un `<h1>` de 21 px, ces micro-capitales ne se lisaient pas
          comme le rang immédiatement inférieur mais comme une annotation, et
          une page qui en empile quatre ressemblait à quatre encadrés sans
          hiérarchie. Il prend la couleur de l'encre et la casse normale ;
          l'accent, lui, reste où il sert – sur la bordure de la carte. */}
      {titre && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: aide ? 6 : 14, flexWrap: "wrap" }}>
          <span style={{ fontSize: 14, fontWeight: 800, color: accent ? c : "var(--encre)", letterSpacing: "-0.01em" }}>{titre}</span>
          {extra}
        </div>
      )}
      {aide && <p style={{ fontSize: 12.5, color: "var(--gris)", lineHeight: 1.6, marginBottom: 16 }}>{aide}</p>}
      {children}
    </div>
  );
}

// Pluriel automatique, sauf mots déjà invariables (« pays »)
export const Compteur = ({ n, mot, couleur = "var(--bleu)" }: { n: number; mot: string; couleur?: string }) => (
  <span style={{ display: "inline-flex", alignItems: "center", height: 22, fontSize: 11.5, fontWeight: 600, color: couleur, background: "var(--carte)", border: `1px solid ${voile(couleur, 35)}`, padding: "0 10px", borderRadius: 6, whiteSpace: "nowrap" }}>
    {n.toLocaleString("fr-FR")} {mot}{n > 1 && !mot.endsWith("s") ? "s" : ""}
  </span>
);

// ── Tableau : filet fin, coins arrondis, défilement interne ───────────────────
export function Tableau({ children, hauteurMax }: { children: React.ReactNode; hauteurMax?: number }) {
  return (
    <div style={{ border: "1px solid var(--filet-carte)", borderRadius: 6, overflow: "hidden", background: "var(--carte)", boxShadow: "var(--ombre-1)" }}>
      <div style={{ overflowX: "auto", overflowY: hauteurMax ? "auto" : undefined, maxHeight: hauteurMax }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>{children}</table>
      </div>
    </div>
  );
}
export const Ligne = ({ children, fond, style }: { children: React.ReactNode; fond?: string; style?: React.CSSProperties }) => (
  <tr style={{ transition: "background 0.12s", background: fond || "transparent", ...style }}
    onMouseEnter={e => (e.currentTarget.style.background = fond || "var(--fond-creux)")}
    onMouseLeave={e => (e.currentTarget.style.background = fond || "transparent")}>
    {children}
  </tr>
);
export const LigneVide = ({ colSpan, texte }: { colSpan: number; texte: string }) => (
  <tr><td colSpan={colSpan} style={{ ...TD, textAlign: "center", color: "var(--gris)", padding: "34px 14px" }}>{texte}</td></tr>
);

/** Une icône Material Symbols – la police auto-hébergée de l'application
    (globals.css), dont seuls les glyphes listés se dessinent. */
export const IconeMaterial = ({ nom, taille = 20, graisse = 400 }: { nom: string; taille?: number; graisse?: number }) => (
  <span className="material-symbols-outlined" aria-hidden
    style={{ fontSize: taille, lineHeight: 1, fontVariationSettings: `'FILL' 0, 'wght' ${graisse}, 'GRAD' 0, 'opsz' 24` }}>{nom}</span>
);

// ── Champ de recherche compact ────────────────────────────────────────────────
export function ChampRecherche({ value, onChange, placeholder, style, arrondi }: {
  value: string; onChange: (v: string) => void; placeholder: string;
  style?: React.CSSProperties;
  /** La recherche de la ligne du titre, à côté du bouton d'action – à sa
      hauteur (36 px) et à ses coins. REPLIÉE EN ICÔNE tant qu'on ne cherche
      pas : la loupe seule, dans un carré bordé, comme le « + » qu'elle
      voisine. Un clic l'ouvre en champ ; elle se replie quand on la quitte
      vide, ou à Échap. Une recherche en cours la garde ouverte : un filtre
      caché ferait croire à une liste complète. */
  arrondi?: boolean;
}) {
  const [ouvert, setOuvert] = useState(false);
  const boite = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const replie = !!arrondi && !ouvert && !value;
  // Le champ s'ouvre en s'élargissant depuis la loupe : la ligne du titre ne
  // saute pas d'un coup de 36 à 238 px.
  useEffect(() => {
    if (!arrondi || !ouvert || !boite.current) return;
    const largeur = boite.current.offsetWidth;
    boite.current.animate?.([{ width: "36px" }, { width: `${largeur}px` }], { duration: 160, easing: "ease-out" });
  }, [arrondi, ouvert]);

  if (replie) {
    const nom = placeholder.replace(/…$/, "");
    return (
      <button type="button" onClick={() => setOuvert(true)} aria-label={nom} title={nom}
        className="ds-bouton ds-bouton--secondaire"
        style={{ width: 36, height: 36, padding: 0, flexShrink: 0, color: "var(--encre)" }}>
        <IconeMaterial nom="search" taille={20} />
      </button>
    );
  }
  const pilule: React.CSSProperties = arrondi
    ? { height: 36, paddingLeft: 36, paddingRight: value ? 34 : 12, fontSize: 13 }
    : { paddingLeft: 32, paddingRight: value ? 30 : 12 };
  return (
    <div ref={boite} style={{ position: "relative", ...style }}>
      {arrondi ? (
        <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--gris)", display: "flex" }}>
          <IconeMaterial nom="search" taille={18} />
        </span>
      ) : (
        <Search size={13} style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: "var(--gris)" }} />
      )}
      <input ref={champ} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        autoFocus={!!arrondi && ouvert}
        onBlur={arrondi ? () => { if (!value) setOuvert(false); } : undefined}
        onKeyDown={arrondi ? e => {
          if (e.key !== "Escape") return;
          if (value) onChange(""); else { setOuvert(false); champ.current?.blur(); }
        } : undefined}
        style={{ ...IS, ...pilule }} />
      {value && (
        <button onClick={() => { onChange(""); champ.current?.focus(); }} aria-label="Effacer" style={{ position: "absolute", right: arrondi ? 13 : 9, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex" }}>
          <X size={12} style={{ color: "var(--gris)" }} />
        </button>
      )}
    </div>
  );
}

// ── Bascule segmentée ─────────────────────────────────────────────────────────
// `n` affiche un compteur dans l'option : on voit ce que vaut un filtre avant
// de le poser (« Passés 1 » évite de cliquer pour découvrir une liste vide).
// `n` : le compte de l'onglet. `null` dit qu'il arrive, et tient sa place –
// sans cela les onglets s'élargissaient à l'arrivée des comptes, et ce qui
// les suit sur la ligne passait à la suivante.
const PASTILLE_SEGMENT: React.CSSProperties = { fontSize: 10, fontWeight: 800, lineHeight: 1, padding: "3px 6px",
  borderRadius: 6, minWidth: 26, boxSizing: "border-box", textAlign: "center" };

export function Segments<T extends string>({ options, value, onChange, accent = "var(--bleu)" }: {
  options: readonly { v: T; l: string; n?: number | null }[]; value: T; onChange: (v: T) => void; accent?: string;
}) {
  return (
    <div className="ds-segments" style={{ padding: 3, gap: 3 }}>
      {options.map(o => {
        const actif = value === o.v;
        return (
          <button key={o.v} onClick={() => onChange(o.v)} aria-pressed={actif} className="ds-segment"
            style={{ padding: o.n !== undefined ? "6px 10px 6px 13px" : "6px 14px", fontSize: 12, color: actif ? accent : undefined }}>
            {o.l}
            {o.n === null && (
              <span aria-hidden style={{ ...PASTILLE_SEGMENT, background: "rgb(var(--gris-rgb) / 0.16)", color: "transparent" }}>0</span>
            )}
            {o.n != null && (
              <span style={{ ...PASTILLE_SEGMENT,
                background: actif ? `${voile(accent, 8)}` : "rgb(var(--gris-rgb) / 0.16)", color: actif ? accent : "var(--gris)" }}>{o.n}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ── Bandeau de résultat ───────────────────────────────────────────────────────
export const Avis = ({ ton, children }: { ton: "ok" | "erreur" | "info"; children: React.ReactNode }) => {
  const c = ton === "ok" ? "var(--vert)" : ton === "erreur" ? "var(--danger)" : "var(--bleu)";
  return (
    <div style={{ padding: "11px 15px", borderRadius: 6, background: `${voile(c, 6)}`, border: `1px solid ${voile(c, 20)}`, fontSize: 12.5, color: c, lineHeight: 1.6 }}>
      {children}
    </div>
  );
};

// ── Zone de dépôt de fichiers ─────────────────────────────────────────────────
export function FileZone({ files, onChange, label, hint, compact }: {
  files: File[]; onChange: (f: File[]) => void; label?: string; hint: string; compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const addFiles = (nf: FileList | null) => { if (nf) onChange([...files, ...Array.from(nf).filter(f => !files.some(e => e.name === f.name))]); };
  const actif = drag || files.length > 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      <div onClick={() => inputRef.current?.click()}
        onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
        style={{ border: `1.5px dashed ${actif ? "var(--bleu)" : "var(--bordure-forte)"}`, borderRadius: 6, padding: compact ? "16px 14px" : "28px 16px", textAlign: "center", cursor: "pointer", background: drag ? "rgb(var(--bleu-rgb) / 0.06)" : actif ? "rgb(var(--bleu-rgb) / 0.03)" : "var(--carte)", transition: "all .15s" }}>
        <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls" multiple style={{ display: "none" }} onChange={e => addFiles(e.target.files)} />
        <UploadCloud size={compact ? 18 : 22} color={actif ? "var(--bleu)" : "var(--gris)"} style={{ marginBottom: compact ? 5 : 7 }} />
        <div style={{ fontSize: compact ? 12.5 : 13, fontWeight: 700, color: actif ? "var(--bleu)" : "var(--texte)" }}>{label || "Déposez le ou les fichiers Excel / CSV"}</div>
        <div style={{ fontSize: 11.5, color: "var(--gris)", marginTop: 3, lineHeight: 1.5 }}>{hint}</div>
      </div>
      {files.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          {files.map((f, i) => (
            <div key={f.name} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "rgb(var(--bleu-rgb) / 0.04)", border: "1px solid rgb(var(--bleu-rgb) / 0.12)", borderRadius: 6, padding: "6px 11px", fontSize: 12 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                <CheckCircle size={12} color="var(--bleu)" style={{ flexShrink: 0 }} />
                <span style={{ color: "var(--encre)", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                <span style={{ color: "var(--gris)", flexShrink: 0 }}>({(f.size / 1024).toFixed(0)} Ko)</span>
              </span>
              <button onClick={() => onChange(files.filter((_, j) => j !== i))} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--gris)", padding: 0, display: "flex" }}><X size={12} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Case à cocher ─────────────────────────────────────────────────────────────
export function Case({ checked, indeterminate, onChange, disabled, titre }: {
  checked: boolean; indeterminate?: boolean; onChange: () => void; disabled?: boolean; titre?: string;
}) {
  return (
    <button onClick={e => { e.stopPropagation(); if (!disabled) onChange(); }} disabled={disabled} title={titre} aria-checked={checked} role="checkbox"
      style={{ width: 17, height: 17, borderRadius: 6, flexShrink: 0, cursor: disabled ? "not-allowed" : "pointer", padding: 0,
        border: `1.5px solid ${checked || indeterminate ? "var(--bleu)" : "var(--bordure-forte)"}`,
        background: checked || indeterminate ? "var(--bleu-action)" : "var(--carte)",
        opacity: disabled ? 0.35 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s" }}>
      {indeterminate
        ? <span style={{ width: 8, height: 2, borderRadius: 1, background: "var(--carte)" }} />
        : checked
        ? <svg width="10" height="8" viewBox="0 0 10 8"><path d="M1 4L3.6 6.5L9 1" stroke="var(--carte)" strokeWidth="1.9" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        : null}
    </button>
  );
}
