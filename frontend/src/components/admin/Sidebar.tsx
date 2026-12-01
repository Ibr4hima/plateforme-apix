"use client";

// Barre latérale de l'espace d'administration – LA navigation de l'espace.
// Présente en permanence sur toutes les pages admin : la destination courante
// est toujours visible, et changer de module ne demande plus d'ouvrir un menu.
//
// ── À MÊME LE FOND, COMME DANS E-VOTING ──────────────────────────────────────
// Ni bandeau, ni colonne peinte : le menu s'écrit sur le fond de la page, comme
// le titre de l'écran. Seuls les blocs et les tableaux sont blancs – ce qui se
// lit – et la coquille, elle, se tait. En tête, le logo de l'APIX dans ses
// couleurs ; puis les pages, par familles ; au pied, le compte.
//
// Une rangée survolée prend un voile d'encre. La page ouverte prend le bleu
// pâle de la charte, le mot en bleu et son icône dans un rond plein : elle se
// repère de loin.
//
// LE MENU EST FIXE, toujours déplié. Il se repliait en rail d'icônes, par une
// pastille posée sur son bord droit : la bascule est retirée, à la demande –
// comme le badge « Admin » à côté du logo, et le cadenas des pages hors
// d'accès, que leur grisé suffit à dire (leur infobulle donne la raison).

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { AUTH_ENFORCED, nomAffiche, pageAdminAccessible, ROLE_LABELS } from "@/lib/authGate";
import { MODULES_ADMIN, IS_DEPLOYED } from "@/components/admin/navAdmin";

// 288 et non 264 : en gras – la page ouverte –, « Pôles & Zones
// d'investissement » et « Opportunités d'investissement » se tronquaient,
// de deux pixels sous Linux et d'une syllabe sur Mac, où la police s'écrit
// plus large. Vingt-quatre pixels de plus leur laissent une marge partout.
const LARGEUR = 288;

// Les pictogrammes de modules viennent de Material Symbols (police subsettée
// sur les glyphes de l'application).
const Ico = ({ nom, taille = 17, rempli = 0 }: {
  nom: string; taille?: number; rempli?: number;
}) => (
  <span className="material-symbols-outlined" aria-hidden
    style={{ fontSize: taille, lineHeight: 1, fontVariationSettings: `'FILL' ${rempli}, 'wght' 400, 'GRAD' 0, 'opsz' 20` }}>{nom}</span>
);

const STYLE = `
/* La rangée : l'icône tient dans une case ronde de 24 px – sur la page
   ouverte, elle passe dans un rond plein sans décaler le mot. */
.nav-lien { position: relative; display: flex; align-items: center; gap: 8px;
  padding: 5px 10px; border-radius: 6px; text-decoration: none; border: none;
  background: transparent; width: 100%; cursor: pointer; text-align: left;
  font-family: inherit; font-size: 13px; font-weight: 500; color: var(--encre);
  transition: background-color 0.15s, color 0.15s; }
.nav-ico { flex: none; width: 24px; height: 24px; display: grid; place-items: center;
  border-radius: 6px; color: var(--gris-fort); transition: color 0.15s; }
.nav-lien:hover { background: rgb(var(--encre-rgb) / 0.05); }
.nav-lien:hover .nav-ico { color: var(--encre); }
.nav-lien:focus-visible { outline: 2px solid rgb(var(--bleu-rgb) / 0.4); outline-offset: -2px; }
.nav-lien.actif { background: var(--bleu-voile); color: var(--bleu); font-weight: 600; }
.nav-lien.actif .nav-ico { background: var(--bleu-action); color: var(--sur-bleu); }

.nav-lien.bloque { opacity: 0.45; cursor: not-allowed; }
.nav-lien.bloque:hover { background: transparent; }
.nav-lien.bloque:hover .nav-ico { color: var(--gris-fort); }
.nav-txt { min-width: 0; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`;

export default function Sidebar() {
  const pathname = usePathname() || "";
  const { data: session } = useSession();

  const afficheNom = nomAffiche(session?.user?.prenom, session?.user?.nom, session?.user?.email);
  // Pages hors du périmètre du profil connecté (Admin : lecture seule sur un
  // sous-ensemble ; Admin+ : uniquement ses modules cochés).
  const verrouillee = (href: string) => !pageAdminAccessible(session, href.replace("/admin/", ""));

  return (
    <aside aria-label="Navigation de l'administration"
      style={{ width: LARGEUR, flexShrink: 0, height: "100vh", position: "sticky", top: 0, zIndex: 40,
        display: "flex", flexDirection: "column", fontFamily: "var(--font-google-sans)" }}>
      <style>{STYLE}</style>

      {/* ── En-tête : le logo de l'APIX, à la hauteur du titre de l'écran ── */}
      <div style={{ height: 76, flexShrink: 0, display: "flex", alignItems: "center", padding: "0 12px 0 24px" }}>
        {/* 120 × 68 : les proportions de l'image (595 × 337), comme dans les
            barres de titre : sa place est juste avant même qu'elle n'arrive. */}
        <Image src="/logo_apix.png" alt="APIX" width={120} height={68}
          style={{ height: 40, width: "auto", objectFit: "contain", flexShrink: 0 }} />
      </div>

      {/* ── Navigation ── */}
      <nav style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "4px 12px 12px" }}>
        {MODULES_ADMIN.map((item, i) => {
          if (item.type === "section") {
            return (
              <p key={`s${i}`} style={{ margin: 0, padding: i === 0 ? "2px 10px 6px" : "18px 10px 6px",
                fontSize: 10, fontWeight: 700, color: "var(--gris)", letterSpacing: "0.12em",
                textTransform: "uppercase", whiteSpace: "nowrap" }}>
                {item.label}
              </p>
            );
          }

          const actif = pathname === item.href || pathname.startsWith(item.href + "/");
          const nonAutorise = verrouillee(item.href);
          const bloque = (item.disabled && IS_DEPLOYED) || nonAutorise;

          if (bloque) {
            return (
              <div key={item.href} className="nav-lien bloque"
                title={nonAutorise ? "Accès non autorisé pour votre profil" : "Indisponible"}
                style={{ marginBottom: 1, userSelect: "none" }}>
                <span className="nav-ico"><Ico nom={item.icon} /></span>
                <span className="nav-txt">{item.label}</span>
              </div>
            );
          }

          return (
            // title systématique : deux libellés dépassent la largeur dépliée
            // (« Pôles & Zones d'investissement »), l'infobulle les restitue.
            <Link key={item.href} href={item.href} className={`nav-lien${actif ? " actif" : ""}`}
              title={item.label} aria-current={actif ? "page" : undefined}
              style={{ marginBottom: 1 }}>
              <span className="nav-ico"><Ico nom={item.icon} rempli={actif ? 1 : 0} /></span>
              <span className="nav-txt">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* ── Pied : compte, retour au site, déconnexion ── */}
      <div style={{ borderTop: "1px solid var(--bordure)", padding: "10px 12px 12px", flexShrink: 0 }}>
        {session?.user && (
          <div title={afficheNom}
            style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 8px 10px" }}>
            <span style={{ width: 32, height: 32, borderRadius: "6px", flexShrink: 0,
              textTransform: "uppercase", color: "var(--bleu)", background: "rgb(var(--bleu-rgb) / 0.09)",
              display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12.5, fontWeight: 700 }}>
              {(afficheNom || session.user.email || "?").trim().charAt(0)}
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600, color: "var(--encre)", lineHeight: 1.25,
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{afficheNom}</p>
              <p style={{ margin: "2px 0 0", fontSize: 11, color: "var(--gris-fort)", lineHeight: 1.25,
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {ROLE_LABELS[session.user.role || ""] || session.user.role || "–"}
              </p>
            </div>
          </div>
        )}

        <Link href="/" className="nav-lien" title="Page publique">
          <span className="nav-ico"><Ico nom="public" /></span>
          <span className="nav-txt">Page publique</span>
        </Link>

        {(session?.user || AUTH_ENFORCED) && (
          <button onClick={() => signOut({ callbackUrl: "/" })} className="nav-lien" title="Se déconnecter">
            <span className="nav-ico"><Ico nom="logout" /></span>
            <span className="nav-txt">Se déconnecter</span>
          </button>
        )}
      </div>
    </aside>
  );
}
