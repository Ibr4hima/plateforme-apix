"""Prépare Google Sans pour les documents PDF (app/documents/ressources/polices).

    pip install fonttools
    python scripts/polices_documents.py

GOOGLE SANS, LA POLICE DU SITE, aussi sur papier : les mêmes lettres à
l'écran et dans la fiche pays. Elle n'existe qu'en police VARIABLE (graisse
400 à 700, taille optique 17 à 18, grade) : le moteur des documents veut des
fichiers fixes, une graisse par fichier. Ce script en tire quatre — Regular,
Medium, SemiBold, Bold — d'une seule et même source, pour qu'elles
s'accordent entre elles.

À LA PETITE TAILLE OPTIQUE (17), celle que le navigateur choisit pour le
texte du site (font-optical-sizing, de 11 à 16 pixels) : la fiche s'écrit en
corps 6 à 9, et garde ainsi le dessin de l'écran.

RÉDUITES AU LATIN : la police complète couvre une vingtaine d'écritures (5 Mo
par graisse). Les documents de l'APIX n'en lisent qu'une, avec ses accents,
sa ponctuation et ses signes (flèches, exposants, monnaies) ; toutes les
fonctions typographiques sont gardées (chiffres tabulaires, petites
capitales, exposants, crénage).

Licence : SIL Open Font License, sans nom réservé — une version modifiée
garde le nom « Google Sans ». La licence est copiée à côté des fichiers.
"""
from pathlib import Path
import io
import urllib.request

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

SOURCE = "https://raw.githubusercontent.com/google/fonts/main/ofl/googlesans/"
VARIABLE = "GoogleSans%5BGRAD%2Copsz%2Cwght%5D.ttf"
LICENCE = "OFL.txt"
SORTIE = Path(__file__).resolve().parent.parent / "app" / "documents" / "ressources" / "polices"

GRAISSES = {400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold"}
TAILLE_OPTIQUE = 17

# Le latin et ce qui l'accompagne dans un document : accents (Latin-1,
# Latin étendu A et B), ponctuation générale (espaces fines, tirets,
# guillemets, points de suspension), exposants, monnaies, symboles
# littéraux (n°), flèches, signes mathématiques (−, ×, ≤).
PLAGES = ((0x0020, 0x007E), (0x00A0, 0x024F), (0x0300, 0x036F), (0x1E00, 0x1EFF),
          (0x2000, 0x206F), (0x2070, 0x209F), (0x20A0, 0x20CF), (0x2100, 0x214F),
          (0x2190, 0x21FF), (0x2200, 0x22FF))


def lire(nom: str) -> bytes:
    with urllib.request.urlopen(SOURCE + nom, timeout=60) as r:
        return r.read()


def nommer(police: TTFont, graisse: int) -> None:
    """Famille « Google Sans », un style par graisse : le moteur les choisit
    par la famille et la graisse (usWeightClass)."""
    style = GRAISSES[graisse]
    nom_complet = f"Google Sans {style}" if style != "Regular" else "Google Sans"
    table = police["name"]
    for ident in (16, 17, 21, 22, 25):
        table.removeNames(nameID=ident)
    for ident, valeur in ((1, "Google Sans" if style in ("Regular", "Bold") else nom_complet),
                          (2, style if style in ("Regular", "Bold") else "Regular"),
                          (4, f"Google Sans {style}"), (6, f"GoogleSans-{style}"),
                          (16, "Google Sans"), (17, style)):
        table.setName(valeur, ident, 3, 1, 0x409)
        table.setName(valeur, ident, 1, 0, 0)
    police["OS/2"].usWeightClass = graisse
    police["OS/2"].fsSelection = (police["OS/2"].fsSelection & ~0b1100001) | (0b100000 if style == "Bold" else 0b1000000)
    police["head"].macStyle = 1 if style == "Bold" else 0


def main() -> None:
    SORTIE.mkdir(parents=True, exist_ok=True)
    variable = lire(VARIABLE)
    (SORTIE / "google-sans-OFL.txt").write_bytes(lire(LICENCE))
    unicodes = [c for debut, fin in PLAGES for c in range(debut, fin + 1)]
    for graisse, style in GRAISSES.items():
        police = TTFont(io.BytesIO(variable))
        police = instancer.instantiateVariableFont(
            police, {"wght": graisse, "opsz": TAILLE_OPTIQUE, "GRAD": 0}, updateFontNames=False)
        options = subset.Options()
        options.layout_features = ["*"]
        options.name_IDs = ["*"]
        options.name_languages = ["*"]
        options.notdef_outline = True
        options.glyph_names = False
        reducteur = subset.Subsetter(options)
        reducteur.populate(unicodes=unicodes)
        reducteur.subset(police)
        nommer(police, graisse)
        chemin = SORTIE / f"google-sans-{style.lower()}.ttf"
        police.save(chemin)
        print(f"{chemin.name} : {chemin.stat().st_size // 1024} Ko")


if __name__ == "__main__":
    main()
