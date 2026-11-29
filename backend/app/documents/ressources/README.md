# Ressources des documents PDF

Servies au générateur des documents (`app/documents/`), jamais au site. Les documents suivent la charte graphique
de l'APIX (V1, septembre 2026) : papier à en-tête (drapeau, bloc de la République, logo), titres en Anton, texte en
Raleway, mentions et pied de page en Exo, le bleu #004F91 et l'orange #CA631F.

## `polices/`

Les trois polices de la charte, en TTF, libres (SIL Open Font License, la licence voyage avec chaque famille) —
les mêmes fichiers que les documents du SaaS RH de l'APIX :

- Anton, pour les titres et les grands chiffres ;
- Raleway (Light, Regular, Medium, SemiBold, Bold), pour le texte. Ses chiffres par défaut sont à
  l'ancienne : les gabarits demandent ses chiffres alignés (`number-type: "lining"`) ;
- Exo, pour les mentions et le pied de page.

Aucune autre police n'est chargée (`ignore_system_fonts`) : un PDF s'écrit partout avec les mêmes lettres. Un test
vérifie qu'aucune police de secours n'y entre (`tests/test_fiche_pays.py`). Les signes absents des trois polices
sont composés par le gabarit : l'espace fine insécable (U+202F) et la flèche « → » (`gabarits/charte.typ`).

## `images/`

- `logo-apix.svg` et `logo-apix-blanc.svg` : le logo de l'APIX en vectoriel, tracé tel qu'il figure dans la charte
  (page 3, le logo principal), en couleur et en blanc pour les fonds bleus. Net à toute taille et à l'impression.
- `drapeau-senegal.svg` : le drapeau officiel du Sénégal, au-dessus du bloc de la République.

## `drapeaux/`

Les drapeaux des pays, au format 4:3, par code ISO alpha-2 (`fr.svg`), copiés de `frontend/public/drapeaux` (projet
flag-icons, licence MIT, `LICENCE-flag-icons.txt`). L'API est construite sans le dossier du site : elle a ses copies.
Un pays sans fichier n'a pas de drapeau, et le document reste lisible sans.
