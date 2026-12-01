"use client";

import NavActions from "@/components/layout/NavActions";
import BarreTitre, { BarreTitreSegment } from "@/components/shared/BarreTitre";
import VueTerritorialeSenegal from "@/components/shared/VueTerritorialeSenegal";
import { ZONE_TYPE_META as TYPE_META, ZONE_TYPE_ORDER, type ZoneTypeMeta } from "@/components/shared/zoneTypes";
import ZoneDetailModal from "@/components/shared/ZoneDetailModal";
import ErreurChargement from "@/components/shared/ErreurChargement";
import { SkeletonCards } from "@/components/shared/Skeleton";
import { useCallback, useMemo, useState } from "react";
import { useEtatUrl } from "@/lib/useEtatUrl";
import { poleAccent, voile } from "@/lib/couleurs";
import { carteCliquable } from "@/components/shared/PanneauFiltres";

import { API_BASE } from "@/lib/api";
import { requeteDonnees, useDonnees, VIDE } from "@/lib/donnees";
import { useQueryClient } from "@tanstack/react-query";
import { useOuvertureFiche } from "@/lib/ouvertureFiche";

// Les cartes des zones (GET /zones-types/cartes) : les champs des cartes, les
// entreprises installées et éligibles comptées, et celles de chaque pôle
type CartesZones = { zones: any[]; installees_par_pole: Record<string, number> };
// La fiche entière d'une zone
const urlFiche = (id: string) => `${API_BASE}/zones-types/${encodeURIComponent(id)}`;

/** Un nombre à la française : « 2 950 », l'espace fine des milliers. */
const nombre = (n: number) => n.toLocaleString("fr-FR");

/** Ce que les cartes lisent d'une zone (GET /zones-types/cartes). */
type ZoneCarte = {
  id: string; nom_zone: string; type_zone: string; pole_nom?: string | null;
  departement_nom?: string | null; region_nom?: string | null; superficie?: number | null;
  nb_installees?: number | null; nb_eligibles?: number | null;
};

/** Une famille de zones – ZES, ZAI, ZFI – et ce qu'elle compte. */
type Famille = { type: string; meta: ZoneTypeMeta; zones: ZoneCarte[]; entreprises: number };

// ── LA PAGE DES ZONES, REFAITE ────────────────────────────────────────────────
// Elle s'ouvrait sur trois cartes chargées – bandeau de couleur à pastille,
// deux compteurs dans deux encadrés, pied « Voir les zones » à chevron –, et
// rien dessous tant qu'on n'en avait pas cliqué une : une page presque vide.
// Le clic ouvrait un second bandeau qui répétait le nom de la famille.
//
// LES FAMILLES SONT DES ONGLETS. L'une est toujours ouverte – la première au
// départ, celle de l'adresse ensuite (« ?famille=ZAI ») : on arrive sur des
// zones, pas sur un menu. Chaque tuile dit ce que la famille pèse, en deux
// chiffres de même dessin : zones et entreprises. Les hectares, qu'elle
// additionnait, sont retirés à la demande : la superficie se lit zone par
// zone, sur les cartes. La tuile ouverte prend sa couleur – fond voilé,
// bordure teintée – ; le liseré qui coiffait chaque tuile est retiré, à la
// demande aussi.
//
// LES ZONES SE LISENT DU GÉNÉRAL AU PARTICULIER : le pôle, en petites
// capitales dans sa couleur ; le nom ; le lieu ; puis, au pied, les deux
// chiffres d'une zone – sa superficie, ses entreprises. Ce pied est celui des
// autres cartes de la plateforme (accords, signaux) : un filet fin dans la
// marge de la carte, deux colonnes séparées d'un trait clair. Il courait
// d'un bord à l'autre, coupé d'un filet sur toute sa hauteur : des lignes
// plus lourdes que partout ailleurs.

/** Un chiffre et son intitulé, en petites capitales dessous. */
function Chiffre({ valeur, libelle, vide }: { valeur: string; libelle: string; vide?: boolean }) {
  return (
    <div style={{ minWidth: 0 }}>
      <p style={{ fontSize: 21, fontWeight: 800, lineHeight: 1.05, letterSpacing: "-0.01em",
        color: vide ? "var(--gris)" : "var(--encre)", fontVariantNumeric: "tabular-nums", margin: 0 }}>{valeur}</p>
      <p style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase" as const,
        color: "var(--gris)", margin: "6px 0 0" }}>{libelle}</p>
    </div>
  );
}

/** Une famille, en tuile-onglet. */
function TuileFamille({ f, ouverte, onOuvrir }: { f: Famille; ouverte: boolean; onOuvrir: () => void }) {
  const c = f.meta.color;
  const n = f.zones.length;
  return (
    <div {...carteCliquable(onOuvrir)} role="tab" aria-selected={ouverte}
      style={{ minWidth: 0, borderRadius: 6,
        padding: "22px 22px 20px", cursor: ouverte ? "default" : "pointer",
        background: ouverte ? voile(c, 4) : "var(--carte)",
        border: `1px solid ${ouverte ? voile(c, 42) : "var(--filet-carte)"}`,
        boxShadow: "var(--ombre-1)", transition: "box-shadow 0.18s, transform 0.18s, border-color 0.18s, background 0.18s" }}
      onMouseEnter={e => { if (ouverte) return;
        e.currentTarget.style.boxShadow = "var(--ombre-survol)"; e.currentTarget.style.transform = "translateY(-2px)";
        e.currentTarget.style.borderColor = "var(--filet-carte-survol)"; }}
      onMouseLeave={e => {
        e.currentTarget.style.boxShadow = "var(--ombre-1)"; e.currentTarget.style.transform = "none";
        e.currentTarget.style.borderColor = ouverte ? voile(c, 42) : "var(--filet-carte)"; }}>
      <p style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.16em", color: c, margin: 0 }}>{f.type}</p>
      <p style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.3, color: "var(--encre)", margin: "7px 0 20px",
        letterSpacing: "-0.005em" }}>{f.meta.label}</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, auto))", justifyContent: "start", columnGap: 34 }}>
        <Chiffre valeur={nombre(n)} libelle={n > 1 ? "Zones" : "Zone"} />
        <Chiffre valeur={nombre(f.entreprises)} libelle={f.entreprises > 1 ? "Entreprises" : "Entreprise"} vide={!f.entreprises} />
      </div>
    </div>
  );
}

/** La couleur d'un pôle, pour l'écrire : celle de la vue territoriale, à
    défaut un gris lisible – le gris des filets ne se lit pas en texte. */
const couleurPole = (nom: string) => {
  const c = poleAccent(nom);
  return c === "var(--bordure-forte)" ? "var(--gris)" : c;
};

/** Une case du pied de carte, au dessin des cartes d'accords : l'intitulé,
    puis la valeur. */
function Case({ libelle, valeur, vide }: { libelle: string; valeur: string; vide?: boolean }) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <p style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase" as const,
        color: "var(--gris)", margin: "0 0 4px" }}>{libelle}</p>
      <p style={{ fontSize: 12.5, fontWeight: 700, color: vide ? "var(--gris)" : "var(--encre)", margin: 0,
        fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" as const }}>{valeur}</p>
    </div>
  );
}

/** Une zone, en carte : un clic ouvre sa fiche. */
function CarteZone({ zone, onOuvrir, onSurvol }: { zone: ZoneCarte; onOuvrir: () => void; onSurvol: () => void }) {
  // Toutes ses entreprises : installées et éligibles (les deux seuls statuts)
  const entreprises = (zone.nb_installees || 0) + (zone.nb_eligibles || 0);
  const lieu = [zone.departement_nom, zone.region_nom].filter(Boolean).join(", ");
  const superficie = Number(zone.superficie) || 0;
  return (
    <div {...carteCliquable(onOuvrir, `Fiche de la zone ${zone.nom_zone}`)}
      style={{ display: "flex", flexDirection: "column" as const, gap: 13, minWidth: 0, padding: "18px 20px 16px",
        background: "var(--carte)", border: "1px solid var(--filet-carte)", borderRadius: 6, boxShadow: "var(--ombre-1)",
        cursor: "pointer", transition: "box-shadow 0.18s, transform 0.18s, border-color 0.18s" }}
      onMouseEnter={e => { onSurvol();
        e.currentTarget.style.boxShadow = "var(--ombre-survol)"; e.currentTarget.style.transform = "translateY(-2px)";
        e.currentTarget.style.borderColor = "var(--filet-carte-survol)"; }}
      onMouseLeave={e => {
        e.currentTarget.style.boxShadow = "var(--ombre-1)"; e.currentTarget.style.transform = "none";
        e.currentTarget.style.borderColor = "var(--filet-carte)"; }}>
      <div style={{ minWidth: 0 }}>
        {/* Le pôle : la porte d'entrée territoriale de la zone, dans la
            couleur qu'il a sur la carte des pôles. */}
        <p style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: "0.13em", textTransform: "uppercase" as const,
          color: zone.pole_nom ? couleurPole(zone.pole_nom) : "var(--gris)", margin: 0,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>
          {zone.pole_nom || "Pôle non renseigné"}
        </p>
        <h3 style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.3, letterSpacing: "-0.01em", color: "var(--encre)",
          margin: "7px 0 3px" }}>{zone.nom_zone}</h3>
        <p style={{ fontSize: 12, fontWeight: 500, color: "var(--gris)", margin: 0 }}>
          {lieu || "Localisation non renseignée"}
        </p>
      </div>
      <div style={{ display: "flex", alignItems: "center", borderTop: "1px solid var(--bordure)", paddingTop: 13, marginTop: "auto" }}>
        <Case libelle="Superficie" valeur={superficie ? `${nombre(superficie)}\u00a0ha` : "–"} vide={!superficie} />
        <div aria-hidden style={{ width: 1, alignSelf: "stretch", background: "var(--carte-douce)", margin: "0 18px" }} />
        <Case libelle={entreprises > 1 ? "Entreprises" : "Entreprise"} valeur={nombre(entreprises)} vide={!entreprises} />
      </div>
    </div>
  );
}

// ── Les familles et leurs zones ───────────────────────────────────────────────
function ZonesParType({ zones }: { zones: ZoneCarte[] }) {
  const [famille, setFamille] = useEtatUrl<string>("famille", ZONE_TYPE_ORDER[0], ZONE_TYPE_ORDER);
  // La fiche complète (description, activités, entreprises, documents) se
  // demande dès le survol de la carte, et s'ouvre complète – attendue 0,4 s
  // au plus, sans quoi elle s'ouvre sur les champs de la carte et ce qui
  // manque arrive à sa place (lib/ouvertureFiche)
  const queryClient = useQueryClient();
  const prechargerFiche = useCallback((id: string) => { queryClient.prefetchQuery(requeteDonnees(urlFiche(id))); }, [queryClient]);
  const [selId, setSelId] = useState<string | null>(null);
  const qFiche = useDonnees<any>(selId != null ? urlFiche(selId) : null);
  const ficheComplete = !!qFiche.data;
  const fichePrete = useOuvertureFiche(selId, ficheComplete);
  const detailZone = selId == null || !fichePrete ? null : qFiche.data ?? zones.find(z => z.id === selId) ?? null;

  // Les zones par famille, dans l'ordre canonique des types – calculées une
  // fois par liste : ouvrir une fiche ne les recalcule pas
  const familles = useMemo<Famille[]>(() => {
    const parType: Record<string, ZoneCarte[]> = {};
    zones.forEach(z => { (parType[z.type_zone] ||= []).push(z); });
    const rang = (t: string) => { const i = ZONE_TYPE_ORDER.indexOf(t); return i === -1 ? ZONE_TYPE_ORDER.length : i; };
    return Object.entries(parType).map(([type, zs]) => ({
      type,
      meta: TYPE_META[type] || { label: type, color: "var(--gris-fort)", bg: "rgb(var(--gris-rgb) / 0.06)", border: "rgb(var(--gris-rgb) / 0.2)" },
      zones: zs,
      entreprises: zs.reduce((s, z) => s + (z.nb_installees || 0) + (z.nb_eligibles || 0), 0),
    })).sort((a, b) => rang(a.type) - rang(b.type));
  }, [zones]);

  // La famille de l'adresse, à défaut la première qui a des zones
  const ouverte = familles.find(f => f.type === famille) ?? familles[0] ?? null;
  // Les cartes, mémorisées : ouvrir ou fermer une fiche ne les redessine pas
  const grille = useMemo(() => ouverte?.zones.map(z => (
    <CarteZone key={z.id} zone={z} onOuvrir={() => setSelId(z.id)} onSurvol={() => prechargerFiche(z.id)} />
  )), [ouverte, prechargerFiche]);

  if (!ouverte) {
    return <p style={{ fontSize: 13, color: "var(--gris)", textAlign: "center", padding: "70px 0" }}>Aucune zone publiée.</p>;
  }
  const n = ouverte.zones.length;
  return (
    <div>
      <div role="tablist" aria-label="Familles de zones"
        style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14 }}>
        {familles.map(f => (
          <TuileFamille key={f.type} f={f} ouverte={f.type === ouverte.type} onOuvrir={() => setFamille(f.type)} />
        ))}
      </div>

      {/* L'en-tête des zones : celui des autres pages – pastille, titre, compte. */}
      <div role="tabpanel" aria-label={ouverte.meta.label}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" as const, margin: "38px 0 18px" }}>
          <span aria-hidden style={{ width: 9, height: 9, borderRadius: 6, background: ouverte.meta.color, flexShrink: 0 }} />
          <h2 style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--encre)", lineHeight: 1.15, margin: 0 }}>
            {ouverte.meta.label}
          </h2>
          <span className="fiche-puce" style={{ flexShrink: 0, whiteSpace: "nowrap" as const,
            fontVariantNumeric: "tabular-nums", color: "var(--ardoise)" }}>
            {nombre(n)} zone{n > 1 ? "s" : ""}
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 14 }}>
          {grille}
        </div>
      </div>

      {detailZone && <ZoneDetailModal zone={detailZone} complet={ficheComplete} onClose={() => setSelId(null)} />}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function ZonesPage() {
  // Les cartes des zones, sans la liste des entreprises de chacune (4,7 Mo
  // pour 300 zones et 15 000 entreprises) : leurs compteurs suffisent aux
  // cartes et à la vue territoriale, la fiche d'une zone arrive à son
  // ouverture. Servies par le cache React Query : retour instantané sur la page.
  const { data, isPending: loading, isError: erreur, refetch } = useDonnees<CartesZones>(`${API_BASE}/zones-types/cartes`);
  const zones = (data?.zones ?? VIDE) as any[];
  const installeesParPole = data?.installees_par_pole;
  const [onglet,     setOnglet]     = useEtatUrl<"zones"|"territoire">("onglet", "zones", ["zones","territoire"]);


  return (
    <main style={{ minHeight:"100vh", background:"var(--champ)", fontFamily:"var(--font-google-sans)" }}>
      {/* ── Hero ── */}
      <BarreTitre titre={"Zones d'Investissement"} compact actions={<NavActions home flouFond/>}>
        <BarreTitreSegment options={[{v:"zones",l:"Zones d'investissement"},{v:"territoire",l:"Pôles territoires"}]} value={onglet} onChange={setOnglet}/>
      </BarreTitre>

      {/* ── Contenu ── */}
      <section style={{padding:"36px 40px 80px",maxWidth:1280,margin:"0 auto"}}>
        {onglet==="zones" && (
          // L'attente a la forme de la page : trois tuiles, puis des cartes.
          loading ? (
            <>
              <SkeletonCards n={3} cols={3} height={156} gap={14} />
              <div style={{ height: 74 }} />
              <SkeletonCards n={6} cols={3} height={160} gap={14} />
            </>
          ) : erreur ? <ErreurChargement onRetry={()=>refetch()}/> : <ZonesParType zones={zones}/>
        )}
        {onglet==="territoire" && (
          // La carte n'attend pas les zones : elle se dessine tout de suite,
          // et seule la fiche d'un pôle les attend (zonesPretes). Un cadre
          // gris tenait sa place, qui n'avait ni sa forme ni sa taille.
          erreur ? <ErreurChargement onRetry={()=>refetch()}/> : <VueTerritorialeSenegal zones={zones} zonesPretes={!loading} installeesParPole={installeesParPole}/>
        )}
      </section>
    </main>
  );
}
