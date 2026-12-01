// =============================================================================
// La fiche pays en PDF – deux pays face à face, pour les missions de l'APIX.
//
// Les données arrivent toutes mises en forme (app/documents/fiche_pays.py) :
// ce gabarit ne calcule rien, il compose. Les nombres y sont déjà écrits à la
// française, aux mêmes arrondis que l'écran.
//
// Une couverture au modèle de la « page de garde document » de la charte, puis
// les parties : la synthèse, les indicateurs comparés, les échanges
// commerciaux, et pour les fiches « Sénégal × X » les projets annoncés et les
// signaux d'investissement les plus récents. Chaque partie porte sa source
// sous son titre.
// =============================================================================
#import "charte.typ": *

#let D = json(bytes(sys.inputs.donnees))
#let A = D.a
#let B = D.b

#set document(title: D.titre, author: "APIX S.A.", keywords: ("APIX", "fiche pays", A.nom, B.nom))
#show: composition

// La couleur de chaque pays, partout dans le document : le premier en bleu, le
// second en orange, comme les sélecteurs de la page.
#let teinte-texte = (bleu, orange-texte)
#let teinte-trace = (bleu-trace, orange)

// ── Couverture ───────────────────────────────────────────────────────────────
#let LARGEUR = 595.28pt
#let HAUTEUR = 841.89pt

/// Le bord haut du panneau bleu : une courbe qui monte vers la droite, comme
/// celle du papier à en-tête de la charte. `d` la décale vers le haut.
#let bord(d) = (
  curve.move((0pt, 238pt - d)),
  curve.cubic((170pt, 276pt - d), (395pt, 150pt - d), (LARGEUR, 188pt - d)),
)

/// Les ondulations du dos de la charte, ton sur ton, dans le bas du panneau.
#let ondulations = {
  for i in range(34) {
    let base = 470pt + i * 11.5pt
    let amp = 14pt + i * 1.6pt
    let phase = i * 0.16
    let points = range(0, 53).map(k => {
      let x = -20pt + k * 12pt
      let t = k / 52
      (x, base + amp * calc.sin(t * 6.28 * 1.15 + phase) + amp * 0.35 * calc.sin(t * 6.28 * 2.3 - phase * 1.7))
    })
    place(top + left, curve(stroke: 0.7pt + rgb(255, 255, 255, 13),
      curve.move(points.first()), ..points.slice(1).map(p => curve.line(p))))
  }
}

/// Le titre de la couverture, en Anton, dans l'orange de l'APIX en léger
/// dégradé : les deux pays sur une ligne, au plus grand corps qui tient (de
/// 56 à 36 points) ; deux noms trop longs pour une ligne (« Sénégal –
/// Saint-Vincent-et-les-Grenadines ») passent sur deux, un pays par ligne, à
/// un même corps, le tiret au bout de la première. Chaque ligne est sa propre
/// boîte : le dégradé y court du haut des capitales à la ligne de base.
/// La dernière ligne est posée sur la ligne de base du bloc.
#let titre-couverture(a, b, largeur) = context {
  let style(corps, c) = box(text(font: titre, size: corps, tracking: 0.01em, fill: orange-degrade,
    top-edge: "cap-height", bottom-edge: "baseline", c))
  let largeur-de(corps, c) = measure(style(corps, c)).width
  let une = duo-titre(a + " – " + b)
  let corps = 56pt
  while corps > 36pt and largeur-de(corps, une) > largeur { corps -= 1pt }
  if largeur-de(corps, une) <= largeur { return style(corps, une) }
  let l1 = [#upper(a)#h(0.28em)#tiret-titre]
  let l2 = upper(b)
  corps = 48pt
  while corps > 22pt and calc.max(largeur-de(corps, l1), largeur-de(corps, l2)) > largeur { corps -= 1pt }
  stack(dir: ttb, spacing: 0.3 * corps, style(corps, l1), style(corps, l2))
}

#page(margin: 0pt, background: none, {
  papier-a-en-tete()
  // Le liseré orange, puis le panneau bleu jusqu'au bas de la feuille.
  place(top + left, curve(fill: orange, ..bord(3.2pt),
    curve.line((LARGEUR, HAUTEUR)), curve.line((0pt, HAUTEUR)), curve.close()))
  place(top + left, curve(fill: bleu, ..bord(0pt),
    curve.line((LARGEUR, HAUTEUR)), curve.line((0pt, HAUTEUR)), curve.close()))
  place(top + left, box(width: LARGEUR, height: HAUTEUR, clip: true, ondulations))

  // Chaque ligne de la couverture est posée sur sa ligne de base, à sa
  // hauteur sur la feuille, centrée : les blancs entre elles sont ceux qu'on
  // a choisis, pas ceux que laisserait l'enchaînement des paragraphes.
  let ligne(base, contenu) = place(top + center, dy: base, box(width: 470pt, align(center,
    text(top-edge: "baseline", bottom-edge: "baseline", contenu))))
  let blanc-doux = rgb(255, 255, 255, 205)

  // Le titre et son surtitre, ancrés sur la ligne de base du titre (420 pt) :
  // un titre sur deux lignes monte, il ne descend pas sur les drapeaux. Sa
  // hauteur est mesurée, le surtitre posé 20 points au-dessus.
  context {
    let t = titre-couverture(A.nom, B.nom, 470pt)
    let h = measure(t).height
    place(top + center, dy: 420pt - h, box(width: 470pt, align(center, t)))
    ligne(420pt - h - 20pt, text(font: mention, size: 10.5pt, tracking: 0.42em, fill: blanc-doux, "FICHE PAYS"))
  }
  // Les deux drapeaux, cernés de blanc.
  let d = 46pt
  place(top + center, dy: 452pt, stack(dir: ltr, spacing: 16pt,
    box(stroke: 1.2pt + white, radius: 3pt, drapeau(A.drapeau, d, rayon: 3pt)),
    box(stroke: 1.2pt + white, radius: 3pt, drapeau(B.drapeau, d, rayon: 3pt))))
  ligne(540pt, text(weight: 600, size: 10.5pt, fill: white, D.sous_titre))

  // En bas : l'édition, qui l'a préparée, et comment joindre l'APIX — la
  // première chose qu'un investisseur cherche sur un document qu'on lui remet.
  ligne(HAUTEUR - 112pt, text(weight: 600, size: 9pt, fill: white, D.edition))
  ligne(HAUTEUR - 98pt, text(size: 8pt, fill: blanc-doux,
    [Direction de l'Intelligence et des Perspectives Économiques]))
  ligne(HAUTEUR - 66pt, text(font: mention, size: 7.6pt, fill: blanc-doux, D.contacts.at(0)))
  ligne(HAUTEUR - 54pt, text(font: mention, size: 7.6pt, fill: blanc-doux,
    D.contacts.slice(1).map(c => box(c)).join([#h(4pt)·#h(4pt)])))
})

// ── Pages courantes ──────────────────────────────────────────────────────────
#let MARGE = 51pt
#set page(paper: "a4", margin: (x: MARGE, top: 76pt, bottom: 70pt),
  background: fond-de-page("Fiche pays", duo-titre(D.duo), "APIX S.A | Fiche pays " + D.duo, MARGE))

/// Le nom d'un pays dans sa teinte, son drapeau devant ou derrière.
#let pays(p, i, drapeau-apres: false, taille: 8.4pt) = {
  let d = drapeau(p.drapeau, taille * 0.95, rayon: 1pt)
  let n = text(weight: 700, size: taille, fill: teinte-texte.at(i), p.nom)
  if p.drapeau == none { n } else if drapeau-apres { n; h(5pt); box(baseline: 1pt, d) } else { box(baseline: 1pt, d); h(5pt); n }
}

// ── 01 · Synthèse ────────────────────────────────────────────────────────────
#titre-de-partie("01", "Synthèse")

#rangee-de-cartes(D.chiffres)

#if D.accords.len() > 0 {
  rubrique("Accords et traités", resume: if D.accords.len() > 1 [#D.accords.len() accords])
  // Les pastilles de statut ont toutes la largeur de la plus large : les
  // titres des accords s'alignent d'une ligne à l'autre.
  context {
    let largeur = calc.max(..D.accords.map(ac =>
      if ac.statut_libelle == none { 0pt } else { measure(pastille-statut(ac.statut, ac.statut_libelle)).width }))
    for (i, ac) in D.accords.enumerate() {
      // Un accord par ligne, séparés d'un filet très fin comme les lignes des
      // tableaux : le statut à gauche, le titre et les dates à droite.
      if i > 0 { line(length: 100%, stroke: trait-ligne) }
      block(breakable: false, spacing: 0pt, inset: (y: 6pt), grid(columns: (largeur, 1fr), column-gutter: 12pt,
        align: left + top,
        if ac.statut_libelle != none { pastille-statut(ac.statut, ac.statut_libelle) },
        {
          text(weight: 700, size: 8.6pt, fill: encre, ac.titre)
          if ac.details != "" { linebreak(); text(size: 7.6pt, fill: ardoise, ac.details) }
        },
      ))
    }
  }
}

#if D.groupements.len() > 0 {
  rubrique("Appartenances communes", resume: [#D.groupements.len() organisation#if D.groupements.len() > 1 [s]])
  par(leading: 0.75em, D.groupements.join([#h(5pt)#text(fill: filet)[|]#h(5pt)]))
}

// ── 02 · Indicateurs socio-économiques ───────────────────────────────────────
#titre-de-partie("02", "Indicateurs socio-économiques", source: D.sources.indicateurs)

// LE TABLEAU COMPARATIF, À LA FAÇON D'UN RAPPORT IMPRIMÉ. Six colonnes :
// l'indicateur ; pour chaque pays, le nombre (aligné à droite, en chiffres
// tabulaires) et son unité (à gauche, en gris) — les chiffres des deux pays
// tombent d'aplomb d'une ligne à l'autre, quelle que soit l'unité ; l'année,
// écrite une fois. Chaque pays est souligné de sa couleur, celle de ses
// courbes et de ses barres dans le reste du document.
//
// Les rubriques sont des intitulés de second rang du tableau : jamais seules
// en bas de page, et répétées en haut de la suivante avec l'en-tête des pays
// quand une rubrique s'y poursuit.
#{
  let nombre(c) = text(size: 8.8pt, weight: 500, fill: if c.nombre == "–" { ardoise } else { encre }, c.nombre)
  let unite(c) = text(size: 7.2pt, fill: ardoise, c.unite)
  let haut = (top: 9pt, bottom: 7pt)
  let entete-pays(p, i) = table.cell(colspan: 2, align: center + bottom, inset: haut, pays(p, i))
  let corps = ()
  for cat in D.indicateurs {
    corps.push(table.header(level: 2, table.cell(colspan: 7, inset: (top: 10pt, bottom: 4.5pt),
      text(weight: 700, size: 6.9pt, tracking: 0.12em, fill: bleu, upper(cat.nom)))))
    for (j, l) in cat.lignes.enumerate() {
      if j > 0 { corps.push(table.hline(stroke: trait-ligne)) }
      corps += (
        text(size: 8.6pt, fill: encre, l.libelle),
        nombre(l.a), unite(l.a), nombre(l.b), unite(l.b),
        text(size: 7.2pt, fill: ardoise, l.annee),
      )
      // UNE RUBRIQUE NE SE COUPE JAMAIS : une cellule invisible, dans une
      // colonne de largeur nulle, couvre toutes ses lignes et les déclare
      // insécables. La rubrique passe entière à la page suivante plutôt que
      // d'y laisser une ligne seule sous l'en-tête répété.
      if j == 0 { corps.push(table.cell(rowspan: cat.lignes.len(), breakable: false, [])) }
    }
  }
  set text(number-width: "tabular")
  table(
    columns: (1fr, 54pt, 44pt, 54pt, 44pt, 50pt, 0pt),
    column-gutter: (12pt, 3.5pt, 18pt, 3.5pt, 14pt, 0pt),
    stroke: none,
    inset: (x: 0pt, y: 4.4pt),
    align: (left + horizon, right + horizon, left + horizon, right + horizon, left + horizon, right + horizon, left),
    table.header(
      table.hline(stroke: trait-cadre),
      table.cell(align: left + bottom, inset: haut, intitule-colonne("Indicateur")),
      entete-pays(A, 0), entete-pays(B, 1),
      table.cell(align: right + bottom, inset: haut, intitule-colonne("Année")),
      [],
      table.hline(stroke: trait-intitules),
      table.hline(start: 1, end: 3, stroke: 1.5pt + bleu-trace),
      table.hline(start: 3, end: 5, stroke: 1.5pt + orange),
    ),
    ..corps,
    table.hline(stroke: trait-cadre),
  )
}

// ── 03 · Échanges commerciaux ────────────────────────────────────────────────
#if D.echanges != none {
  let E = D.echanges
  titre-de-partie("03", "Échanges commerciaux", source: D.sources.echanges)

  // Le face-à-face : les deux sens en vis-à-vis, la balance au milieu.
  let sens(de, vers, i, s, droite) = align(if droite { right } else { left }, stack(dir: ttb, spacing: 7pt,
    text(weight: 700, size: 6.6pt, tracking: 0.09em, fill: ardoise, upper[#de.nom → #vers.nom]),
    text(font: titre, size: 22pt, fill: teinte-texte.at(i), s.montant),
    text(size: 7.4pt, fill: ardoise, s.note)))
  block(breakable: false, grid(columns: (1fr, 150pt, 1fr), column-gutter: 14pt, align: horizon,
    sens(A, B, 0, E.ab, false),
    block(width: 100%, fill: fond, radius: 6pt, inset: (x: 10pt, y: 11pt), align(center, stack(dir: ttb, spacing: 7pt,
      capitales("Balance commerciale"),
      text(font: titre, size: 15pt, fill: if E.balance.faveur == none { encre } else { teinte-texte.at(E.balance.faveur) }, E.balance.montant),
      par(leading: 0.5em, text(size: 7pt, fill: ardoise, E.balance.texte))))),
    sens(B, A, 1, E.ba, true),
  ))
  v(4pt)
  text(size: 7pt, fill: ardoise)[Cumul des échanges enregistrés, #E.periode.]

  // La trajectoire : les deux sens, année par année, sur une même échelle.
  if E.courbe != none {
    let C = E.courbe
    rubrique("Évolution annuelle", resume: {
      for (i, (de, vers)) in ((A, B), (B, A)).enumerate() {
        box(baseline: -2.2pt, line(length: 12pt, stroke: 1.6pt + teinte-trace.at(i)))
        h(4pt)
        [#de.nom → #vers.nom]
        if i == 0 { h(12pt) }
      }
    })
    let H = 150pt
    let G = 40pt   // la colonne des graduations
    let Dr = 58pt  // la place des étiquettes de fin de courbe
    block(breakable: false, width: 100%, height: H + 16pt, layout(taille => {
      set text(number-width: "tabular")
      let L = taille.width - G - Dr
      let px(x) = G + x * L
      let py(y) = H - y * H
      // Les graduations : un filet fin et sa valeur à gauche.
      for g in C.graduations {
        place(top + left, dx: G, dy: py(g.y), line(length: L, stroke: (if g.y == 0 { 0.6pt + filet } else { 0.4pt + filet-doux })))
        place(top + left, dx: 0pt, dy: py(g.y) - 3.6pt, box(width: G - 7pt, align(right, text(size: 6.6pt, fill: ardoise, g.texte))))
      }
      // Les années sous l'axe.
      for a in C.abscisses {
        place(top + left, dx: px(a.x) - 14pt, dy: H + 5pt, box(width: 28pt, align(center, text(size: 6.6pt, fill: ardoise, a.texte))))
      }
      // Les deux courbes, puis leur point final cerclé de blanc.
      for (i, serie) in (C.ab, C.ba).enumerate() {
        let pts = serie.enumerate().filter(((k, y)) => y != none).map(((k, y)) => (px(C.x.at(k)), py(y)))
        if pts.len() > 1 {
          place(top + left, curve(stroke: (paint: teinte-trace.at(i), thickness: 1.5pt, cap: "round", join: "round"),
            curve.move(pts.first()), ..pts.slice(1).map(p => curve.line(p))))
        }
        if pts.len() > 0 {
          let (x, y) = pts.last()
          place(top + left, dx: x - 3.4pt, dy: y - 3.4pt, circle(radius: 3.4pt, fill: white))
          place(top + left, dx: x - 2.4pt, dy: y - 2.4pt, circle(radius: 2.4pt, fill: teinte-trace.at(i)))
        }
      }
      // La valeur de la dernière année au bout de chaque courbe.
      for (i, e) in C.fins.enumerate() {
        if e != none {
          place(top + left, dx: G + L + 7pt, dy: py(e.y) - 4pt,
            text(weight: 700, size: 7.4pt, fill: teinte-texte.at(i), e.texte))
        }
      }
    }))

    // Les dernières années en chiffres, sous la courbe : un petit tableau au
    // dessin des autres, en millions de dollars (l'unité une fois, en tête).
    // Chaque sens porte la couleur de sa courbe.
    if E.recentes != none {
      let R = E.recentes
      let n = R.annees.len()
      let haut = (top: 7pt, bottom: 6pt)
      v(10pt)
      set text(number-width: "tabular")
      table(
        columns: (1fr,) + (50pt,) * n, column-gutter: 8pt, stroke: none, inset: (x: 0pt, y: 5pt),
        align: (left + horizon,) + (right + horizon,) * n,
        table.header(
          table.hline(stroke: trait-cadre),
          table.cell(align: left + bottom, inset: haut, intitule-colonne("En millions de dollars")),
          ..R.annees.map(a => table.cell(align: right + bottom, inset: haut, intitule-colonne(a))),
          table.hline(stroke: trait-intitules),
        ),
        text(weight: 600, size: 8.2pt, fill: teinte-texte.at(0))[#A.nom → #B.nom],
        ..R.ab.map(x => text(size: 8.6pt, weight: 500, fill: encre, x)),
        table.hline(stroke: trait-ligne),
        text(weight: 600, size: 8.2pt, fill: teinte-texte.at(1))[#B.nom → #A.nom],
        ..R.ba.map(x => text(size: 8.6pt, weight: 500, fill: encre, x)),
        table.hline(stroke: trait-cadre),
      )
    }
  }

  // LA COMPOSITION, EN UN TABLEAU À DEUX MOITIÉS : ce que chaque pays vend à
  // l'autre, au dessin des autres tableaux. Chaque moitié a son sens en tête,
  // dans la couleur du pays qui vend et souligné d'elle ; les principaux
  // produits, le reste en une ligne, puis le total ; montants en millions de
  // dollars et parts en pour cent, les unités dans les intitulés.
  //
  // UN SEUL TABLEAU, ET NON DEUX : les rangs se font face ligne à ligne — le
  // premier produit de chaque sens sur la même ligne —, et un nom sur deux
  // lignes d'un côté ne décale plus l'autre ; les totaux tombent en face.
  // Une colonne vide sépare les deux moitiés, que les filets ne traversent pas.
  if E.composition != none {
    let K = E.composition
    rubrique("Composition des échanges", resume: [Principaux produits, cumul #E.periode])
    let cotes = (K.ab, K.ba)
    let moitie(c) = if c == 0 { (start: 0, end: 3) } else { (start: 4, end: 7) }
    let filet(c, trait) = table.hline(..moitie(c), stroke: trait)
    let valeur(x, gras: false, couleur: encre) = text(size: 8.2pt, weight: if gras { 700 } else { 500 }, fill: couleur, x)
    let vide = ([], [], [])
    let haut = (top: 7pt, bottom: 6pt)
    let corps = ()
    let n = calc.max(K.ab.lignes.len(), K.ba.lignes.len(), 1)
    for k in range(n) {
      for c in range(2) {
        let lignes = cotes.at(c).lignes
        if k > 0 and k < lignes.len() { corps.push(filet(c, trait-ligne)) }
      }
      for c in range(2) {
        let lignes = cotes.at(c).lignes
        if k < lignes.len() {
          let l = lignes.at(k)
          corps += (text(size: 7.8pt, fill: encre, l.ressource), valeur(l.montant), valeur(l.part))
        } else if k == 0 {
          corps.push(table.cell(colspan: 3, text(size: 7.8pt, fill: ardoise)[Aucun échange enregistré dans ce sens.]))
        } else {
          corps += vide
        }
        if c == 0 { corps.push([]) }
      }
    }
    if K.ab.reste != none or K.ba.reste != none {
      for c in range(2) { if cotes.at(c).reste != none { corps.push(filet(c, trait-ligne)) } }
      for c in range(2) {
        let r = cotes.at(c).reste
        if r != none {
          corps += (text(size: 7.8pt, fill: ardoise, r.libelle), valeur(r.montant, couleur: ardoise),
                    valeur(r.part, couleur: ardoise))
        } else { corps += vide }
        if c == 0 { corps.push([]) }
      }
    }
    for c in range(2) { if cotes.at(c).lignes.len() > 0 { corps.push(filet(c, trait-intitules)) } }
    for c in range(2) {
      if cotes.at(c).lignes.len() > 0 {
        corps += (text(size: 7.8pt, weight: 700, fill: encre, "Total"), valeur(cotes.at(c).total, gras: true),
                  valeur("100,0", gras: true))
      } else { corps += vide }
      if c == 0 { corps.push([]) }
    }
    // D'un seul tenant : coupé en bas de page, le tableau perdait son en-tête.
    block(breakable: false, above: 0pt, {
      set text(number-width: "tabular")
      table(
        columns: (1fr, 44pt, 32pt, 22pt, 1fr, 44pt, 32pt), column-gutter: (8pt, 8pt, 0pt, 0pt, 8pt, 8pt),
        stroke: none, inset: (x: 0pt, y: 4.6pt),
        align: (left + horizon, right + horizon, right + horizon, left, left + horizon, right + horizon, right + horizon),
        table.header(
          filet(0, trait-cadre), filet(1, trait-cadre),
          ..range(2).map(c => {
            let (de, vers) = if c == 0 { (A, B) } else { (B, A) }
            (table.cell(align: left + bottom, inset: haut,
               text(weight: 700, size: 8.2pt, fill: teinte-texte.at(c))[#de.nom → #vers.nom]),
             table.cell(align: right + bottom, inset: haut, intitule-colonne("M $")),
             table.cell(align: right + bottom, inset: haut, intitule-colonne("Part (%)"))) + if c == 0 { ([],) } else { () }
          }).flatten(),
          filet(0, 1.5pt + teinte-trace.at(0)), filet(1, 1.5pt + teinte-trace.at(1)),
        ),
        ..corps,
        filet(0, trait-cadre), filet(1, trait-cadre),
      )
    })
  }
}

// ── 04 · Projets annoncés, 05 · Signaux d'investissement (fDi Markets) ──────
// Fiches « Sénégal × X » seulement. Les plus récents de chaque liste : la fiche
// les cite, la plateforme garde le reste.

/// Un tableau du relevé, au dessin des autres : chaque colonne déclare son
/// intitulé, sa largeur et son alignement ; les montants sont en millions de
/// dollars, l'unité dans l'intitulé.
#let tableau(colonnes, lignes, cellules) = {
  let haut = (top: 7pt, bottom: 6pt)
  let corps = ()
  for (k, l) in lignes.enumerate() {
    if k > 0 { corps.push(table.hline(stroke: trait-ligne)) }
    corps += cellules(l)
  }
  set text(number-width: "tabular")
  table(
    columns: colonnes.map(c => c.at(1)), column-gutter: 8pt, stroke: none, inset: (x: 0pt, y: 5pt),
    align: colonnes.map(c => c.at(2) + horizon),
    table.header(
      table.hline(stroke: trait-cadre),
      ..colonnes.map(c => table.cell(align: c.at(2) + bottom, inset: haut, intitule-colonne(c.at(0)))),
      table.hline(stroke: trait-intitules),
    ),
    ..corps,
    table.hline(stroke: trait-cadre),
  )
}

/// Le rang d'une ligne : un simple numéro, en gris.
#let rang(n) = text(size: 7pt, fill: ardoise, str(n))

// Chaque partie d'un seul tenant — titre, ligne de lecture, tableau : dix
// lignes au plus, elles tiennent toujours sur une page, et une liste coupée
// après sa première ligne se lisait mal de part et d'autre de la coupure.
#for P in D.fdi { block(breakable: false, width: 100%, above: 26pt, {
  titre-de-partie(P.numero, P.titre, source: D.sources.fdi)
  // Le sens de lecture, chaque pays dans sa teinte, et ce que la liste montre.
  block(below: 9pt, text(size: 8.6pt, {
    text(weight: 700, fill: teinte-texte.at(P.origine), P.partenaire)
    text(weight: 700)[ → ]
    text(weight: 700, fill: teinte-texte.at(1 - P.origine), P.senegal)
    text(weight: 700, fill: encre, P.portee)
    text(fill: ardoise)[#h(3pt)·#h(3pt)#P.compte]
  }))
  if P.genre == "projets" {
    tableau((
        ("N°", 12pt, right), ("Entreprise", 1fr, left), ("Secteur", 1fr, left),
        ("Activité", 1fr, left), ("Montant (M $)", 58pt, right), ("Emplois", 34pt, right),
        ("Annonce", 54pt, right)),
      P.lignes,
      l => (rang(l.rang),
            text(weight: 600, size: 7.9pt, fill: encre, l.entreprise),
            text(size: 7.4pt, l.secteur), text(size: 7.4pt, l.activite),
            text(size: 8.2pt, weight: 500, fill: encre, l.montant),
            text(size: 8.2pt, weight: 500, fill: encre, l.emplois),
            text(size: 7.6pt, fill: ardoise, l.periode)))
  } else {
    // TOUTES LES DESTINATIONS VISÉES, d'où la colonne la plus large : une
    // liste de cinq ou six pays s'y lit sur deux lignes. Chaque destination
    // est d'un seul tenant (box) : la ligne se coupe entre deux pays, jamais
    // dans « Afrique du Sud » ou « Côte d'Ivoire ».
    tableau((
        ("N°", 14pt, right), ("Entreprise", 1fr, left), ("Destination visée", 1.65fr, left),
        ("Investissement (M $)", 86pt, right), ("Fonds levés (M $)", 74pt, right), ("Annonce", 58pt, right)),
      P.lignes,
      l => (rang(l.rang),
            text(weight: 600, size: 7.9pt, fill: encre, l.entreprise),
            text(size: 7.6pt, if l.destinations.len() == 0 [–] else { l.destinations.map(box).join[, ] }),
            text(size: 8.2pt, weight: 500, fill: encre, l.investissement),
            text(size: 8.2pt, weight: 500, fill: encre, l.fonds),
            text(size: 7.6pt, fill: ardoise, l.periode)))
  }
}) }
