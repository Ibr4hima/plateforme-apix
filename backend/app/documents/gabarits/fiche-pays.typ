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
// signaux d'investissement les plus récents ; les sources pour finir.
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

/// Le titre de la couverture, en Anton jaune : les deux pays sur une ligne,
/// au plus grand corps qui tient (de 56 à 36 points) ; deux noms trop longs
/// pour une ligne (« République démocratique du Congo × Saint-Vincent-et-les-
/// Grenadines ») passent sur deux, un pays par ligne, à un même corps.
/// La dernière ligne est posée sur la ligne de base du bloc.
#let titre-couverture(a, b, largeur) = context {
  let style(corps, c) = text(font: titre, size: corps, tracking: 0.01em, fill: jaune,
    top-edge: "cap-height", bottom-edge: "baseline", c)
  let largeur-de(corps, c) = measure(style(corps, c)).width
  let une = duo-titre(a + " × " + b)
  let corps = 56pt
  while corps > 36pt and largeur-de(corps, une) > largeur { corps -= 1pt }
  if largeur-de(corps, une) <= largeur { return style(corps, une) }
  let l1 = upper(a)
  let l2 = [#croix-titre#h(0.26em)#upper(b)]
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

/// Une rangée de tableau : une grille aux colonnes du tableau, sur fond gris
/// une ligne sur deux, aux coins arrondis comme les tableaux de la plateforme.
/// Ses chiffres sont TABULAIRES (de même chasse) : d'une ligne à l'autre, les
/// unités et les virgules tombent d'aplomb. Le texte courant et les grands
/// chiffres gardent les chiffres proportionnels, plus serrés.
#let rangee(colonnes, cellules, alterne: false, inset: (x: 6pt, y: 5.2pt), alignements: none,
            chiffres: "tabular") = block(
  width: 100%, fill: if alterne { fond } else { none }, radius: 3pt, inset: inset, spacing: 0pt, breakable: false, {
    set text(number-width: chiffres)
    grid(columns: colonnes, column-gutter: 8pt, align: if alignements == none { horizon } else { alignements },
      ..cellules)
  })

// ── 01 · Synthèse ────────────────────────────────────────────────────────────
#titre-de-partie("01", "Synthèse")

#rangee-de-cartes(D.chiffres)

#if D.accords.len() > 0 {
  rubrique("Accords et traités", resume: if D.accords.len() > 1 [#D.accords.len() accords])
  let tons = (
    en_vigueur: (rgb("#2F6B1F"), rgb("#EAF3E4")),
    signe: (bleu, fond-bleu),
    expire: (ardoise, fond),
  )
  for (i, ac) in D.accords.enumerate() {
    let (encre-statut, fond-statut) = tons.at(ac.statut, default: (ardoise, fond))
    rangee((62pt, 1fr), alterne: calc.odd(i), alignements: (left + top, left + top), chiffres: "proportional", (
      if ac.statut_libelle != none {
        box(inset: (x: 5pt, y: 3pt), radius: 3pt, fill: fond-statut,
          text(weight: 700, size: 6pt, tracking: 0.08em, fill: encre-statut, upper(ac.statut_libelle)))
      },
      {
        text(weight: 700, size: 8.6pt, fill: encre, ac.titre)
        if ac.details != "" { linebreak(); text(size: 7.6pt, fill: ardoise, ac.details) }
      },
    ))
  }
}

#if D.groupements.len() > 0 {
  rubrique("Appartenances communes", resume: [#D.groupements.len() organisation#if D.groupements.len() > 1 [s]])
  par(leading: 0.75em, D.groupements.join([#h(5pt)#text(fill: filet)[|]#h(5pt)]))
}

// ── 02 · Indicateurs socio-économiques ───────────────────────────────────────
#titre-de-partie("02", "Indicateurs socio-économiques")

#let COLS-IND = (1fr, 86pt, 120pt, 86pt)

/// La barre en papillon : deux barres qui partent du centre, chacune mesurée
/// au plus grand des deux ; la plus longue pleine, l'autre plus claire.
#let papillon(barre, mene) = {
  if barre == none { return none }
  let demi = 58pt
  let moitie(i) = {
    let part = barre.at(i)
    let l = calc.max(part * demi, if part > 0 { 1.5pt } else { 0pt })
    let c = teinte-trace.at(i)
    let teinte = if mene == i { c } else { c.transparentize(55%) }
    // Arrondie au bout de la donnée, droite au centre, d'où elle part.
    let r = if i == 0 { (left: 3pt) } else { (right: 3pt) }
    box(width: demi, height: 6pt, fill: piste, radius: r,
      align(if i == 0 { right } else { left }, box(width: l, height: 6pt, fill: teinte, radius: r)))
  }
  grid(columns: (demi, demi), column-gutter: 4pt, moitie(0), moitie(1))
}

/// Une valeur et son millésime dessous.
#let valeur-annee(cellule, i, mene) = {
  let fort = mene == i
  let v = text(weight: if fort { 700 } else { 500 }, size: 8.4pt,
    fill: if cellule.valeur == "–" { ardoise } else if fort { teinte-texte.at(i) } else { encre }, cellule.valeur)
  if cellule.annee == none { v } else {
    stack(dir: ttb, spacing: 2.6pt, v, text(size: 6.4pt, fill: ardoise, cellule.annee))
  }
}

// UN TABLEAU, ET NON UNE SUITE DE BLOCS : son en-tête (les deux pays) se
// répète en haut de la page où il se poursuit, et chaque rubrique y est une
// rangée insécable — une rubrique ne se coupe jamais en deux.
#table(columns: 1fr, stroke: none, inset: 0pt,
  table.header(block(width: 100%, stroke: (bottom: 0.8pt + filet), below: 0pt,
    rangee(COLS-IND, inset: (x: 6pt, top: 2pt, bottom: 6pt), (
      capitales("Indicateur"),
      align(right, pays(A, 0, drapeau-apres: true)),
      [],
      align(left, pays(B, 1)),
    )))),
  ..D.indicateurs.map(cat => block(breakable: false, width: 100%, inset: (top: 11pt), {
    block(above: 0pt, below: 5pt, {
      grid(columns: (auto, 1fr), column-gutter: 8pt, align: horizon,
        text(weight: 700, size: 7pt, tracking: 0.12em, fill: bleu, upper(cat.nom)),
        line(length: 100%, stroke: 0.5pt + filet-doux))
    })
    for (j, l) in cat.lignes.enumerate() {
      rangee(COLS-IND, alterne: calc.odd(j), inset: (x: 6pt, y: 4.6pt), (
        text(weight: 600, size: 8.4pt, fill: encre, l.libelle),
        align(right, valeur-annee(l.a, 0, l.mene)),
        align(center, papillon(l.barre, l.mene)),
        align(left, valeur-annee(l.b, 1, l.mene)),
      ))
    }
  })))

// ── 03 · Échanges commerciaux ────────────────────────────────────────────────
#if D.echanges != none {
  let E = D.echanges
  titre-de-partie("03", "Échanges commerciaux")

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

    // Les dernières années en chiffres, sous la courbe.
    if E.recentes != none {
      let R = E.recentes
      v(8pt)
      let cols = (1fr,) + (54pt,) * R.annees.len()
      rangee(cols, inset: (x: 6pt, top: 0pt, bottom: 5pt), (capitales("Dernières années"),
        ..R.annees.map(a => align(right, text(weight: 700, size: 7pt, fill: ardoise, a)))))
      for (i, (de, vers, vals)) in ((A, B, R.ab), (B, A, R.ba)).enumerate() {
        rangee(cols, alterne: i == 0, inset: (x: 6pt, y: 4.4pt), (
          text(weight: 600, size: 8pt, fill: teinte-texte.at(i))[#de.nom → #vers.nom],
          ..vals.map(v => align(right, text(size: 8pt, fill: encre, v)))))
      }
    }
  }

  // La composition : ce que chacun vend à l'autre, côte à côte.
  if E.composition != none {
    let K = E.composition
    rubrique("Composition des échanges", resume: [Principaux produits, cumul #E.periode])
    let colonne(de, vers, i, c) = {
      block(width: 100%, inset: (bottom: 6pt), below: 4pt, stroke: (bottom: 0.6pt + filet),
        grid(columns: (1fr, auto), align: bottom,
          text(weight: 700, size: 8pt, fill: teinte-texte.at(i))[#de.nom → #vers.nom],
          text(weight: 700, size: 8pt, fill: encre, c.total)))
      if c.lignes.len() == 0 {
        text(size: 7.6pt, fill: ardoise)[Aucun échange enregistré dans ce sens.]
      }
      for l in c.lignes {
        block(breakable: false, above: 8pt, below: 0pt, stack(dir: ttb, spacing: 4pt,
          grid(columns: (1fr, auto, 34pt), column-gutter: 6pt, align: (left + bottom, right + bottom, right + bottom),
            text(size: 7.6pt, fill: encre, l.ressource),
            text(weight: 600, size: 7.6pt, fill: encre, l.montant),
            text(weight: 700, size: 7.6pt, fill: teinte-texte.at(i), l.part_texte)),
          // La barre part de la gauche et suit sa piste, arrondie aux deux bouts.
          box(width: 100%, height: 3.4pt, fill: piste, radius: 1.7pt,
            align(left, box(width: calc.max(l.part, 0.012) * 100%, height: 3.4pt, fill: teinte-trace.at(i),
              radius: (right: 1.7pt, left: 1.7pt))))))
      }
      if c.reste != none {
        block(above: 7pt, text(size: 7pt, fill: ardoise, c.reste))
      }
    }
    // D'un seul tenant : coupées en bas de page, les deux listes perdaient
    // leur titre et se lisaient à moitié de chaque côté de la page.
    block(breakable: false, above: 0pt, {
      set text(number-width: "tabular")
      grid(columns: (1fr, 1fr), column-gutter: 22pt, colonne(A, B, 0, K.ab), colonne(B, A, 1, K.ba))
    })
  }
}

// ── 04 · Projets annoncés, 05 · Signaux d'investissement (fDi Markets) ──────
// Fiches « Sénégal × X » seulement. Les plus récents de chaque liste : la fiche
// les cite, la plateforme garde le reste.

/// Un tableau du relevé : chaque colonne déclare son titre, sa largeur et son
/// alignement ; l'en-tête se répète si le tableau passe à la page suivante.
#let tableau(colonnes, lignes, cellules) = {
  let largeurs = colonnes.map(c => c.at(1))
  let alignements = colonnes.map(c => c.at(2) + horizon)
  table(columns: 1fr, stroke: none, inset: 0pt,
    table.header(block(width: 100%, stroke: (bottom: 0.8pt + filet), below: 0pt,
      rangee(largeurs, inset: (x: 6pt, top: 4pt, bottom: 5pt), alignements: alignements,
        colonnes.map(c => capitales(c.at(0), taille: 6.1pt))))),
    ..lignes.enumerate().map(((k, l)) => rangee(largeurs, alterne: calc.odd(k),
      inset: (x: 6pt, y: 4.4pt), alignements: alignements, cellules(l))))
}

// Chaque partie d'un seul tenant — titre, ligne de lecture, tableau : dix
// lignes au plus, elles tiennent toujours sur une page, et une liste coupée
// après sa première ligne se lisait mal de part et d'autre de la coupure.
#for P in D.fdi { block(breakable: false, width: 100%, above: 26pt, {
  titre-de-partie(P.numero, P.titre)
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
        ("#", 16pt, left), ("Entreprise", 1.35fr, left), ("Secteur", 1.1fr, left),
        ("Activité", 1.15fr, left), ("Montant", 50pt, right), ("Emplois", 38pt, right),
        ("Annonce", 58pt, right)),
      P.lignes,
      l => (pastille-rang(l.rang),
            text(weight: 600, size: 7.8pt, fill: encre, l.entreprise),
            text(size: 7.5pt, l.secteur), text(size: 7.5pt, l.activite),
            text(size: 7.8pt, fill: encre, l.montant), text(size: 7.8pt, fill: encre, l.emplois),
            text(size: 7.5pt, fill: ardoise, l.periode)))
  } else {
    tableau((
        ("#", 16pt, left), ("Entreprise", 1.5fr, left), ("Destination visée", 1.2fr, left),
        ("Investissement", 64pt, right), ("Fonds levés", 54pt, right), ("Annonce", 58pt, right)),
      P.lignes,
      l => (pastille-rang(l.rang),
            text(weight: 600, size: 7.8pt, fill: encre, l.entreprise),
            text(size: 7.5pt, l.destination),
            text(size: 7.8pt, fill: encre, l.investissement),
            text(size: 7.8pt, fill: encre, l.fonds),
            text(size: 7.5pt, fill: ardoise, l.periode)))
  }
}) }

// ── Sources ──────────────────────────────────────────────────────────────────
#block(above: 26pt, breakable: false, {
  titre-annexe("Sources et notes")
  v(4pt)
  set par(justify: true, leading: 0.55em, spacing: 0.75em)
  for s in D.sources {
    par(text(size: 7.2pt, fill: anthracite)[#text(weight: 700, s.theme) #h(2pt) #s.texte])
  }
})
