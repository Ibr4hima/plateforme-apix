"use client";

// Coquille de l'espace d'administration – LA MÊME PRÉSENTATION QUE LES PAGES
// PUBLIQUES : une barre blanche sur toute la largeur, puis la colonne de
// gauche et le contenu. La barre est celle des pages publiques (BarreTitre),
// au pixel – logo de l'APIX, filet, titre de l'écran, onglets à sa suite –,
// et la colonne de gauche y est le menu de l'administration, là où les pages
// publiques ont leurs filtres. Seules changent les commandes de droite :
// « accueil » et « menu » y cèdent la place aux outils de la page, la loupe et
// le « + ».
//
// LA COQUILLE PEINT LA BARRE, LA PAGE LA REMPLIT. La coquille pose le fond
// blanc, le filet, le logo ; l'en-tête de la page (EnteteAdmin) – titre,
// compte, onglets, recherche, création – se pose dessus, à la place exacte du
// titre (règle `.entete-page` ci-dessous). Il reste DANS LA PAGE, et non
// transporté dans la barre par un portail : il est ainsi dans le HTML servi,
// présent dès le premier affichage, au lieu d'apparaître une fois le script
// chargé, après le reste de l'écran. Une page qui ne pose pas d'en-tête
// garde, dans la barre, le libellé de son module dans le menu.
//
// LA LECTURE SEULE ENGLOBE TOUT. Le profil « Admin » grise les actions
// d'écriture (classe `ro-w`) par une règle posée sur un ancêtre : le « + » de
// la barre doit rester dessous.

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Sidebar from "@/components/admin/Sidebar";
import LectureSeule from "@/components/admin/LectureSeule";
import { MODULES_ADMIN } from "@/components/admin/navAdmin";
import { GAUCHE_TITRE_BARRE, HAUTEUR_BARRE_ADMIN, LOGO_BARRE, MARGE_BARRE, TITRE_BARRE } from "@/components/admin/barreAdmin";

// L'en-tête de la page, fixé sur la barre : du bord gauche du titre jusqu'à
// la marge de droite, sur la hauteur de la barre (filet exclu), au-dessus
// d'elle. Sans logo – les téléphones le cachent (`.barre-titre-logo`) –, le
// titre revient à la marge.
//
// Les commandes de droite (la loupe) ont le dessin des commandes publiques
// (classe `nav-cmd`), et leur rendu : la règle qui les grise au repos n'est
// chargée que par la barre de l'accueil, pas par celles des pages – ni ici.
const STYLE = `
.entete-page { position: fixed; top: 0; left: ${GAUCHE_TITRE_BARRE}px; right: ${MARGE_BARRE}px;
  height: ${HAUTEUR_BARRE_ADMIN - 1}px; z-index: 46; display: flex; align-items: center; gap: 16px;
  min-width: 0; font-family: var(--font-google-sans); }
@media (max-width: 640px) { .entete-page { left: ${MARGE_BARRE}px; } }
.coquille-admin:has(.entete-page) .barre-admin-defaut { display: none; }
`;

export default function AdminChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  const ouvert = MODULES_ADMIN.find(m => m.type === "link" && (pathname === m.href || pathname.startsWith(m.href + "/")));
  const titreDuModule = ouvert && ouvert.type === "link" ? ouvert.label : "Administration";

  return (
    <LectureSeule>
      <div className="coquille-admin" style={{ minHeight: "100vh", background: "var(--fond)" }}>
        <style>{STYLE}</style>
        <header style={{ position: "sticky", top: 0, zIndex: 45, background: "var(--carte)",
          borderBottom: "1px solid var(--bordure)", padding: `0 ${MARGE_BARRE}px`, fontFamily: "var(--font-google-sans)" }}>
          <div style={{ height: HAUTEUR_BARRE_ADMIN - 1, display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
            {/* Le logo mène à l'accueil du site, comme sur les pages publiques
                – la commande « accueil » n'est plus dans la barre. */}
            <span className="barre-titre-logo" style={{ display: "flex", alignItems: "center", gap: 16, flexShrink: 0 }}>
              <Link href="/" aria-label="Accueil" style={{ display: "flex" }}>
                <Image src="/logo_apix.png" alt="APIX Sénégal" width={120} height={68}
                  style={{ height: LOGO_BARRE.hauteur, width: LOGO_BARRE.largeur, objectFit: "contain" }} />
              </Link>
              <span aria-hidden style={{ width: 1, height: 26, background: "var(--bordure-forte)" }} />
            </span>
            <p className="barre-admin-defaut" style={TITRE_BARRE}>{titreDuModule}</p>
          </div>
        </header>
        <div style={{ display: "flex", alignItems: "flex-start" }}>
          <Sidebar />
          {/* minWidth:0 – sans quoi une grille ou un tableau large pousserait la
              colonne au-delà de la fenêtre au lieu de défiler dans son cadre. */}
          <main style={{ flex: 1, minWidth: 0 }}>{children}</main>
        </div>
      </div>
    </LectureSeule>
  );
}
