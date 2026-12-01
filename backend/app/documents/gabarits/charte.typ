// =============================================================================
// La charte graphique de l'APIX (V1, septembre 2026), pour les documents.
//
// Les couleurs, les polices et les motifs de la charte, et les pièces que les
// documents de la plateforme assemblent : le papier à en-tête (drapeau, bloc
// de la République, logo), l'en-tête et le pied des pages courantes, les
// titres, les cartes de chiffres, les tableaux.
//
// LES MÊMES MESURES QUE LES AUTRES DOCUMENTS DE L'APIX. Le bloc de la
// République est celui que le SaaS RH a mesuré sur la maquette du papier à
// en-tête (corps, graisses, lignes de base, ramenés à l'A4) ; le pied de page
// est celui des documents du vote, mesuré sur le guide de l'électeur : la
// référence en capitales bleues, le numéro en orange contre un filet bleu qui
// descend jusqu'au bord de la feuille, comme sur chaque page de la charte.
//
// Polices libres (OFL) : Anton, la police de titre de la charte, pour les
// titres et les grands chiffres ; Google Sans, la police du site, pour le
// texte — les mêmes lettres à l'écran et sur papier, et de vrais chiffres
// tabulaires pour les colonnes de nombres ; Exo, celle de la charte, pour les
// mentions et le pied de page.
// =============================================================================

// ── Couleurs ─────────────────────────────────────────────────────────────────
// Les deux couleurs principales, et deux des secondaires pour le texte.
#let bleu = rgb("#004F91")
#let orange = rgb("#CA631F")
#let anthracite = rgb("#383838")
#let ardoise = rgb("#546775")
#let jaune = rgb("#FFE500")
// L'orange des petits textes, plus soutenu : #CA631F n'atteint pas le contraste
// voulu sur le blanc (4,5:1) à petite taille.
#let orange-texte = rgb("#B14600")
// Le bleu des TRACÉS (courbes, barres) : un pas plus clair que le bleu de la
// charte, à la clarté de l'orange. Deux séries de poids égal se comparent
// sans que la plus foncée paraisse la plus grande (vérifié : écart de teinte
// suffisant pour toutes les formes de daltonisme).
#let bleu-trace = rgb("#1663A6")
// Les gris de structure : filets, fonds alternés, cartes. Le fond est le gris
// clair de la charte (#F5F7F9).
#let filet = rgb("#D5DDE5")
#let filet-doux = rgb("#E4E9EF")
#let fond = rgb("#F5F7F9")
#let fond-bleu = rgb("#EDF3F9")
#let piste = rgb("#E9EDF2")
#let encre = rgb("#1F2933")

// ── Polices ──────────────────────────────────────────────────────────────────
#let texte = "Google Sans"
#let titre = "Anton"
#let mention = "Exo"

// ── Le signe que les polices n'ont pas ───────────────────────────────────────
// L'espace fine insécable (U+202F), qui sépare les milliers et précède « % » :
// aucune des trois polices ne l'a. Elle est dessinée à sa chasse, un peu plus
// de la moitié d'une espace de Google Sans (0,256 em).
#let espace-fine = box(width: 0.16em)

/// Le tiret des titres en Anton, entre les deux pays : celui de la police est
/// le trait d'union, court et bas (0,25 em, centré à 0,31 em quand les
/// capitales montent à 0,86 em) — entre deux noms en capitales, il paraît
/// tombé. Il est tracé ici, centré sur la hauteur des capitales, d'une
/// demi-capitale de long. Sur un titre en dégradé, il prend la teinte du
/// milieu des lettres, à la hauteur où il se trouve.
#let tiret-titre = context {
  let c = text.fill
  let couleur = if type(c) == gradient { c.sample(50%) } else { c }
  let long = 0.44em
  let epais = 0.09em
  let haut = 0.859em
  box(width: long + 0.04em, height: haut, place(top + left, dx: 0.02em, dy: haut / 2 - epais / 2,
    rect(width: long, height: epais, fill: couleur)))
}

/// Deux pays face à face, en Anton : « SÉNÉGAL – FRANCE ».
#let duo-titre(mots) = upper(mots).split(" – ").join([#h(0.28em)#tiret-titre#h(0.28em)])

/// L'orange de la charte en léger dégradé, pour les grands titres sur le bleu :
/// plus clair en haut des lettres, l'orange de l'APIX (#CA631F) en bas. En
/// aplat, cet orange ne contraste qu'à 2,1:1 sur le bleu de la charte ; le
/// haut éclairci le porte au-delà de 3:1, et le titre se lit de loin.
#let orange-degrade = gradient.linear(rgb("#F29A4F"), orange, angle: 90deg)

// Les règles de composition de tout document à la charte.
#let composition(corps) = {
  set text(font: texte, size: 9pt, fill: anthracite, lang: "fr", region: "SN",
           number-type: "lining", hyphenate: auto)
  set par(justify: false, leading: 0.62em, spacing: 1.1em)
  show "\u{202F}": espace-fine
  // « 1er » s'écrit avec son ordinal en exposant, à la française.
  show "1er": [1#super[er]]
  corps
}

// ── Le drapeau, le logo ──────────────────────────────────────────────────────
#let drapeau-senegal(largeur) = image("/ressources/images/drapeau-senegal.svg", width: largeur)
#let logo(hauteur, blanc: false) = image(
  if blanc { "/ressources/images/logo-apix-blanc.svg" } else { "/ressources/images/logo-apix.svg" },
  height: hauteur)

/// Le drapeau d'un pays (SVG de flag-icons, 4:3), aux coins de la plateforme
/// et cerné d'un filet très fin : un drapeau à fond blanc (Japon) ne se perd
/// pas sur le papier.
#let drapeau(chemin, hauteur, rayon: 1.5pt) = {
  if chemin == none { return none }
  box(height: hauteur, width: hauteur * 4 / 3, radius: rayon, clip: true,
      stroke: 0.4pt + rgb(0, 0, 0, 40),
      image(chemin, width: hauteur * 4 / 3, height: hauteur, fit: "cover"))
}

// ── Le papier à en-tête ──────────────────────────────────────────────────────
// Mesuré sur la maquette de la charte, en points, depuis le coin de la feuille.
#let PAPIER = (
  milieu-du-bloc: 122pt,
  haut-du-drapeau: 29.4pt,
  hauteur-du-drapeau: 21.6pt,
  droite-du-logo: 544.5pt,
  hauteur-du-logo: 50pt,
)
// Le bloc de la République : texte, graisse, corps, ligne de base. La devise,
// en Light sur la maquette, prend le Regular : Google Sans ne descend pas
// sous la graisse 400.
#let LIGNES-DU-BLOC = (
  ("REPUBLIQUE DU SENEGAL", 600, 9.12pt, 68.82pt),
  ("UN PEUPLE – UN BUT – UNE FOI", 400, 6.31pt, 75.99pt),
  ("*****", 400, 6.31pt, 83.15pt),
  ("PRESIDENCE DE LA REPUBLIQUE", 600, 8.33pt, 92.7pt),
  ("*****", 400, 6.31pt, 100.11pt),
  ("SECRETARIAT GENERAL", 500, 6.31pt, 105.12pt),
  ("*****", 400, 6.31pt, 113.48pt),
  ("Agence pour la Promotion des Investissements", 400, 6.31pt, 120.41pt),
  ("et des Grands Travaux", 400, 6.31pt, 128.12pt),
)

/// L'en-tête du papier de la charte, posé sur la feuille entière : à gauche,
/// le drapeau au-dessus du bloc de la République, chaque ligne centrée sur
/// lui ; à droite, le logo, son milieu à la hauteur du milieu du bloc.
#let papier-a-en-tete() = {
  let m = PAPIER.milieu-du-bloc
  let ld = PAPIER.hauteur-du-drapeau * 3 / 2
  place(top + left, dx: m - ld / 2, dy: PAPIER.haut-du-drapeau, drapeau-senegal(ld))
  for (mots, graisse, corps, base) in LIGNES-DU-BLOC {
    place(top + left, dx: m - 110pt, dy: base, box(width: 220pt, align(center,
      text(font: texte, weight: graisse, size: corps, fill: rgb("#111111"),
           top-edge: "baseline", bottom-edge: "baseline", mots))))
  }
  let milieu = (PAPIER.haut-du-drapeau + LIGNES-DU-BLOC.last().at(3)) / 2
  place(top + right, dx: -(595.28pt - PAPIER.droite-du-logo),
        dy: milieu - PAPIER.hauteur-du-logo / 2, logo(PAPIER.hauteur-du-logo))
}

// ── L'en-tête et le pied des pages courantes ─────────────────────────────────
// Le pied, mesuré sur le guide de l'électeur (documents du vote) : la
// référence et le numéro sur une même ligne de base à 28,92 pt du bas ; le
// filet, 0,75 pt de large, monte à 45,42 pt du bas, son bord droit sur la
// marge du texte, et le numéro s'arrête à 7,58 pt de lui.
#let PIED = (ligne-de-base: 28.92pt, hauteur-du-filet: 45.42pt, filet: 0.75pt, ecart: 7.58pt)

/// Le fond d'une page courante : l'en-tête (le genre du document à gauche, son
/// sujet en Anton à droite, sur un filet) et le pied (la référence, le numéro
/// de la page). `marge` est celle du texte, à gauche comme à droite.
#let fond-de-page(genre, sujet, reference, marge) = context {
  let largeur = page.width
  let hauteur = page.height
  let droite = largeur - marge
  // En-tête
  place(top + left, dx: marge, dy: 40pt, text(font: texte, weight: 500, size: 7.2pt,
    tracking: 0.14em, fill: anthracite, top-edge: "baseline", bottom-edge: "baseline", upper(genre)))
  // Le sujet est posé par le haut de ses capitales (0,859 em en Anton), et non
  // par sa ligne de base : le tiret tracé qu'il contient monte à cette
  // hauteur, et une ligne posée sur sa base descendrait d'autant.
  place(top + right, dx: -marge, dy: 41.5pt - 0.859 * 12.5pt, text(font: titre, size: 12.5pt,
    tracking: 0.02em, fill: bleu, top-edge: "cap-height", bottom-edge: "baseline", sujet))
  place(top + left, dx: marge, dy: 48.5pt, line(length: largeur - 2 * marge, stroke: 0.5pt + ardoise))
  // Pied
  let base = hauteur - PIED.ligne-de-base
  let x-filet = droite - PIED.filet
  place(top + left, dx: x-filet, dy: hauteur - PIED.hauteur-du-filet,
        rect(width: PIED.filet, height: PIED.hauteur-du-filet, fill: bleu))
  let numero = {
    let n = counter(page).get().first()
    if n < 10 { "0" + str(n) } else { str(n) }
  }
  place(top + right, dx: -(largeur - x-filet + PIED.ecart), dy: base,
    text(font: mention, size: 8.4pt, weight: 400, fill: orange, top-edge: "baseline",
         bottom-edge: "baseline", numero))
  place(top + left, dx: marge, dy: base, text(font: mention, size: 7.39pt, fill: bleu,
    top-edge: "baseline", bottom-edge: "baseline", upper(reference)))
}

// ── Les titres ───────────────────────────────────────────────────────────────
/// La source d'une partie, écrite sous son titre : « Source : fDi Markets ».
/// Le gris des notes, au corps du texte courant ; une source qui a un lien
/// (le site d'une base) est cliquable dans le PDF.
/// `source` : (nom: …, lien: … facultatif) ou none.
#let ligne-de-source(source) = {
  if source == none { return none }
  let lien = source.at("lien", default: none)
  // Graisse normale, explicitement : sous un titre, le texte hériterait du gras.
  text(size: 8pt, weight: 400, fill: ardoise,
    [Source : #if lien != none { link(lien, source.nom) } else { source.nom }])
}

/// Le titre d'une partie : son numéro en orange, son nom en bleu, en Anton,
/// sur un filet de toute la largeur ; sa source dessous, alignée sur le nom,
/// avant le filet. Il part toujours avec ce qui le suit.
/// C'est un vrai titre (`heading`) : il devient un signet du PDF, et le
/// lecteur navigue de partie en partie depuis le panneau latéral.
#let titre-de-partie(numero, nom, source: none) = {
  // Une pile aux écarts comptés, de ligne de base à ligne de base : le filet
  // tombe à 20 points sous le titre, que la partie ait une source ou non —
  // la source occupe le blanc qui séparait le titre de son filet.
  show heading.where(level: 1): it => block(above: 26pt, below: 13pt, sticky: true, breakable: false,
    stack(dir: ttb, spacing: if source != none { 8pt } else { 20pt },
      grid(columns: (auto, 1fr), column-gutter: 9pt, row-gutter: 4pt, align: bottom,
        text(font: titre, size: 17pt, weight: 400, fill: orange, bottom-edge: "baseline", numero),
        text(font: titre, size: 17pt, weight: 400, fill: bleu, tracking: 0.01em, bottom-edge: "baseline", upper(nom)),
        ..if source != none { ([], text(bottom-edge: "baseline", ligne-de-source(source))) },
      ),
      line(length: 100%, stroke: 0.5pt + filet),
    ))
  heading(level: 1, numbering: none)[#numero #nom]
}

/// Le titre d'une rubrique, dans une partie : petites capitales bleues, un
/// filet qui court jusqu'au bord, et à droite ce que la rubrique résume.
#let rubrique(nom, resume: none) = block(above: 18pt, below: 9pt, sticky: true, breakable: false, {
  grid(columns: (auto, 1fr, auto), column-gutter: 8pt, align: horizon,
    text(weight: 700, size: 7.4pt, tracking: 0.12em, fill: bleu, upper(nom)),
    line(length: 100%, stroke: 0.5pt + filet),
    if resume != none { text(size: 7.6pt, fill: ardoise, resume) },
  )
})

/// Le statut d'un accord, dans la pastille de sa fiche sur la plateforme
/// (.fiche-statut) — un aplat très léger de sa couleur, aux coins arrondis,
/// vert pour « En vigueur », bleu pour « Signé non en vigueur », gris pour
/// « Expiré », teintes de l'écran, aplats composés sur le blanc (10 %, 8 %) —
/// mais en capitales légèrement espacées, comme les documents imprimés.
#let TONS-STATUT = (
  en_vigueur: (rgb("#188038"), rgb("#E8F2EB")),
  signe: (bleu, rgb("#EBF2F6")),
  expire: (rgb("#6B7280"), rgb("#F4F4F5")),
)
#let pastille-statut(statut, libelle, taille: 6.6pt) = {
  let (encre-statut, fond-statut) = TONS-STATUT.at(statut, default: TONS-STATUT.expire)
  // Les marges et les coins de l'écran, rapportés au corps : 10 px et 4 px
  // de marge, 6 px de rayon pour un texte de 12 px.
  box(inset: (x: taille * 0.83, y: taille * 0.36), radius: taille * 0.5,
    fill: fond-statut, text(size: taille, weight: 600, tracking: 0.07em, fill: encre-statut, upper(libelle)))
}

/// Un intitulé en petites capitales : libellés des cartes, en-têtes de colonnes.
#let capitales(mots, couleur: ardoise, taille: 6.6pt, graisse: 700) = text(
  weight: graisse, size: taille, tracking: 0.09em, fill: couleur, upper(mots))

// ── Les chiffres clés ────────────────────────────────────────────────────────
/// Une rangée de cartes de chiffres : le libellé en capitales bleues, le
/// chiffre en Anton, sa portée en gris dessous. LES CARTES S'ALIGNENT ENTRE
/// ELLES : les chiffres sur une même ligne, quelle que soit la longueur des
/// libellés (une ou deux lignes), et toutes à la hauteur de la plus haute —
/// une portée longue (« Congo → Saint-Vincent-et-les-Grenadines ») agrandit la
/// rangée au lieu de chevaucher son chiffre.
#let rangee-de-cartes(chiffres, ecart: 8pt) = layout(taille => {
  let n = chiffres.len()
  let interieur = (taille.width - ecart * (n - 1)) / n - 22pt
  let libelle(c) = par(leading: 0.42em, capitales(c.libelle, couleur: bleu, taille: 6.3pt))
  let note(c) = par(leading: 0.45em, text(size: 7pt, fill: ardoise, c.note))
  let haut-libelle = calc.max(..chiffres.map(c => measure(block(width: interieur, libelle(c))).height))
  let haut-note = calc.max(..chiffres.map(c => measure(block(width: interieur, note(c))).height))
  grid(columns: (1fr,) * n, column-gutter: ecart, ..chiffres.map(c => block(width: 100%, fill: fond,
    radius: 6pt, inset: (x: 11pt, top: 10pt, bottom: 10pt), stack(dir: ttb,
      block(height: haut-libelle, spacing: 0pt, libelle(c)),
      v(9pt),
      text(font: titre, size: 19pt, fill: encre, tracking: 0.01em, top-edge: "cap-height",
           bottom-edge: "baseline", c.valeur),
      v(8pt),
      block(height: haut-note, spacing: 0pt, note(c))))))
})

// ── Les tableaux ─────────────────────────────────────────────────────────────
// CEUX D'UN RAPPORT IMPRIMÉ, NON CEUX D'UN ÉCRAN : un filet au-dessus et
// au-dessous du tableau et sous ses intitulés, tous trois du même trait fin
// gris bleuté ; un filet très fin entre deux lignes, qui guide l'œil d'une
// colonne à l'autre sur toute la largeur. Ni fond alterné, ni cadre, ni
// couleur sur les valeurs : la couleur d'un pays ne marque que son intitulé.
// Les nombres sont en chiffres tabulaires, alignés à droite ; leur unité, à
// part, en gris.
#let trait-intitules = 0.5pt + rgb("#A9B8C6")
// Le cadre du tableau, en haut et en bas : le trait des intitulés, exactement.
#let trait-cadre = trait-intitules
#let trait-ligne = 0.4pt + rgb("#E1E7ED")

/// L'intitulé d'une colonne : petites capitales grises.
#let intitule-colonne(mots) = capitales(mots, taille: 6.2pt)
