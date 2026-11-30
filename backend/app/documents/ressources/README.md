# Ressources des documents PDF

Servies au générateur des documents (`app/documents/`), jamais au site. Les documents suivent la charte graphique
de l'APIX (V1, septembre 2026) : papier à en-tête (drapeau, bloc de la République, logo), titres en Anton, mentions et
pied de page en Exo, le bleu #004F91 et l'orange #CA631F ; le texte est en Google Sans, la police du site.

## `polices/`

Trois polices libres (SIL Open Font License, la licence voyage avec chaque famille) :

- Anton, la police de titre de la charte, pour les titres et les grands chiffres ;
- Google Sans, la police du site, pour le texte : les mêmes lettres à l'écran et sur papier. Regular, Medium,
  SemiBold et Bold sont tirées de sa police variable (google/fonts) à la petite taille optique, celle du texte à
  l'écran, et réduites au latin par `scripts/polices_documents.py`, qui les régénère. Ses chiffres tabulaires
  alignent les colonnes de nombres ;
- Exo, la police de mentions de la charte, pour le pied de page et les coordonnées.

Aucune autre police n'est chargée (`ignore_system_fonts`) : un PDF s'écrit partout avec les mêmes lettres. Un test
vérifie qu'aucune police de secours n'y entre (`tests/test_fiche_pays.py`). Le seul signe absent des trois polices,
l'espace fine insécable (U+202F) des milliers, est composé par le gabarit (`gabarits/charte.typ`).

## `images/`

- `logo-apix.svg` et `logo-apix-blanc.svg` : le logo de l'APIX en vectoriel, tracé tel qu'il figure dans la charte
  (page 3, le logo principal), en couleur et en blanc pour les fonds bleus. Net à toute taille et à l'impression.
- `drapeau-senegal.svg` : le drapeau officiel du Sénégal, au-dessus du bloc de la République.

## `drapeaux/`

Les drapeaux des pays, au format 4:3, par code ISO alpha-2 (`fr.svg`), copiés de `frontend/public/drapeaux` (projet
flag-icons, licence MIT, `LICENCE-flag-icons.txt`). L'API est construite sans le dossier du site : elle a ses copies.
Un pays sans fichier n'a pas de drapeau, et le document reste lisible sans.
