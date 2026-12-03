// Les drapeaux emoji sur les systèmes qui n'en ont pas.
//
// LE PROBLÈME. Les drapeaux de la plateforme sont des emoji (DrapeauPays) : une
// paire de « lettres régionales » que la police d'emoji du système dessine en
// drapeau. Celle de Windows (Segoe UI Emoji) n'a PAS de drapeaux : Chrome et
// Edge y montrent deux lettres – « SN », « FR » – là où un Mac, un iPhone, un
// Android ou Firefox (qui embarque sa propre police d'emoji) montrent le
// drapeau. D'où un même site, des drapeaux sur un poste et pas sur l'autre.
//
// LA RÉPONSE. Une police de drapeaux servie par le site (public/polices, jamais
// un CDN) : « Twemoji Country Flags », 78 Ko, bornée par unicode-range aux
// seuls caractères des drapeaux – elle ne touche à aucun autre texte. Son nom
// est dans la pile de la police du site (layout.tsx, `fallback`), mais sa
// @font-face n'est déclarée QUE sur un navigateur qui ne sait pas dessiner les
// drapeaux. Partout ailleurs ce nom ne désigne rien, et le système garde ses
// propres drapeaux.
//
// LA DÉTECTION, avant tout affichage (script en tête de page) : un emoji dessiné
// sur un canevas d'un pixel, une fois en blanc, une fois en noir. Un glyphe en
// couleur ignore la couleur demandée – même pixel les deux fois ; des lettres
// la suivent. Si le visage souriant sort en couleur et le drapeau suisse en
// lettres, le système a des emoji mais pas de drapeaux : on déclare la police,
// on la précharge et l'on marque la page. Méthode du paquet
// country-flag-emoji-polyfill (MIT), d'où vient la police – licence dans
// public/polices.
//
// `font-display: block` et non `swap` : le temps que la police arrive, le
// drapeau reste blanc plutôt que d'afficher ses deux lettres, puis de sauter.
//
// Module sans React : le gabarit racine, composant serveur, l'importe.

export const POLICE_DRAPEAUX = "Twemoji Country Flags";
export const URL_POLICE_DRAPEAUX = "/polices/twemoji-drapeaux.woff2?v=1";

/** Posée sur <html> quand la police de drapeaux du site remplace celle du
    système. Les listes natives (<select>), que le système dessine sans les
    polices du site, s'en servent pour retirer leurs drapeaux. */
export const CLASSE_SANS_DRAPEAUX = "sans-drapeaux-emoji";

const PILE_EMOJI = `"Twemoji Mozilla","Apple Color Emoji","Segoe UI Emoji","Segoe UI Symbol","Noto Color Emoji","EmojiOne Color","Android Emoji",sans-serif`;
const PLAGE = "U+1F1E6-1F1FF,U+1F3F4,U+E0062-E0063,U+E0065,U+E0067,U+E006C,U+E006E,U+E0073-E0074,U+E0077,U+E007F";

export const SCRIPT_DRAPEAUX = `(function(){try{
var c=document.createElement("canvas");c.width=c.height=1;
var x=c.getContext("2d",{willReadFrequently:true});if(!x)return;
x.textBaseline="top";x.font="100px "+${JSON.stringify(PILE_EMOJI)};x.scale(.01,.01);
function px(t,s){x.clearRect(0,0,100,100);x.fillStyle=s;x.fillText(t,0,0);return x.getImageData(0,0,1,1).data.join(",");}
function couleur(t){var b=px(t,"#fff"),n=px(t,"#000");return n===b&&n.indexOf("0,0,0,")!==0;}
if(!couleur("\\ud83d\\ude0a")||couleur("\\ud83c\\udde8\\ud83c\\udded"))return;
var h=document.head,s=document.createElement("style"),l=document.createElement("link");
s.textContent='@font-face{font-family:"${POLICE_DRAPEAUX}";src:url("${URL_POLICE_DRAPEAUX}") format("woff2");font-display:block;unicode-range:${PLAGE}}';
h.appendChild(s);
l.rel="preload";l.as="font";l.type="font/woff2";l.crossOrigin="anonymous";l.href="${URL_POLICE_DRAPEAUX}";h.appendChild(l);
document.documentElement.classList.add("${CLASSE_SANS_DRAPEAUX}");
}catch(e){}})();`;
