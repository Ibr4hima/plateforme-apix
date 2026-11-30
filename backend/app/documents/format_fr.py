"""Les nombres et les dates à la française, comme sur la plateforme.

LES MÊMES RÈGLES QUE L'ÉCRAN (frontend/src/lib/format.ts) : un document qui
écrirait « 1,9 Md $ » là où la page affiche « 1,93 Md $ » ferait douter des
deux. Les montants gardent trois chiffres significatifs (aucune décimale à
partir de 100, une entre 10 et 100, deux en dessous), changent d'unité à
999,5 et non à 1 000, et un montant qui ne vaut pas 1 dans son unité passe à
l'unité inférieure : 0,64 M $ s'écrit « 640 k $ ».

LES ESPACES INSÉCABLES SONT POSÉES ICI, pas laissées au hasard de la
composition : l'espace fine (U+202F) sépare les milliers et précède « % »,
l'espace insécable (U+00A0) lie un nombre à son unité. Une ligne ne coupe
jamais « 1,93 | Md $ ». Les polices de la charte n'ont pas l'espace fine : le
gabarit la dessine à sa chasse (voir charte.typ).

L'arrondi est celui de l'écran — au plus proche, la moitié loin de zéro — et
non celui de Python, qui arrondit 0,125 à 0,12 (au pair).
"""
from __future__ import annotations

from datetime import date
from decimal import ROUND_HALF_UP, Decimal
import math

FINE = "\u202f"
INSECABLE = "\u00a0"

MOIS = ("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
        "septembre", "octobre", "novembre", "décembre")


def _valide(v) -> bool:
    return v is not None and isinstance(v, (int, float)) and math.isfinite(v)


def nombre(v: float | None, decimales: int = 0, minimum: int = 0) -> str:
    """Un nombre nu à la française : « 1 234,5 », « – » s'il manque.
    `decimales` est le maximum (les zéros finaux tombent), `minimum` le
    nombre de décimales toujours écrites."""
    if not _valide(v):
        return "–"
    quantum = Decimal(1).scaleb(-decimales)
    d = Decimal(repr(float(v))).quantize(quantum, rounding=ROUND_HALF_UP)
    signe = "-" if d < 0 else ""
    entier, _, frac = f"{abs(d):f}".partition(".")
    frac = frac.rstrip("0")
    if len(frac) < minimum:
        frac = frac.ljust(minimum, "0")
    groupes = []
    while len(entier) > 3:
        groupes.insert(0, entier[-3:])
        entier = entier[:-3]
    groupes.insert(0, entier)
    texte = FINE.join(groupes) + ("," + frac if frac else "")
    # Un négatif que l'arrondi efface (−0,004) s'écrit « 0 », pas « -0 ».
    if signe and texte.strip("0,") == "":
        signe = ""
    return f"{'−' if signe else ''}{texte}"


def decimales_significatives(a: float) -> int:
    return 0 if a >= 100 else 1 if a >= 10 else 2


def nombre_sig(v: float) -> str:
    """Trois chiffres significatifs, au plus deux décimales : 2,90 → « 2,9 »."""
    return nombre(v, decimales_significatives(abs(v)))


PALIER = 999.5
PALIERS_USD = ((f"Md{INSECABLE}$", 1e9), (f"M{INSECABLE}$", 1e6), (f"k{INSECABLE}$", 1e3))
PALIERS_COMPACTS = (("Md", 1e9), ("M", 1e6), ("k", 1e3))


def _echelonne_parties(v: float, paliers, base: str) -> tuple[str, str]:
    """Le nombre et son unité, à la plus grande unité où il vaut au moins 1."""
    a = abs(v)
    for unite, facteur in paliers:
        if a >= PALIER * facteur / 1000:
            return nombre_sig(v / facteur), unite
    return nombre_sig(v), base


def _joindre(parties: tuple[str, str]) -> str:
    """« 1,93 » et « Md $ » → « 1,93 Md $ », lié par une insécable ; « % »
    par une espace fine."""
    nombre_, unite = parties
    if not unite:
        return nombre_
    return f"{nombre_}{FINE if unite == '%' else INSECABLE}{unite}"


def usd_parties(v: float | None) -> tuple[str, str]:
    """Un montant en dollars, en deux morceaux : (« 2,94 », « Md $ »)."""
    if not _valide(v):
        return "–", ""
    return _echelonne_parties(v, PALIERS_USD, "$")


def usd(v: float | None) -> str:
    """Un montant en dollars : « 2,94 Md $ », « 640 k $ »."""
    return _joindre(usd_parties(v))


def millions_usd(v: float | None) -> str:
    """Un montant donné en MILLIONS de dollars (fDi, CNUCED)."""
    return usd(v * 1e6) if _valide(v) else "–"


def compact(v: float | None) -> str:
    """Une grandeur sans devise, aux mêmes paliers : « 2,94 Md », « 640 k »."""
    if not _valide(v):
        return "–"
    return _joindre(_echelonne_parties(v, PALIERS_COMPACTS, ""))


def pourcentage(part: float | None) -> str:
    """Une part (0,123) en pourcentage : « 12,3 % ». Sous 1 %, deux décimales
    — 0,0003 s'écrit « 0,03 % », et non « 0,0 % », qui la ferait nulle ; sous
    0,01 %, « < 0,01 % »."""
    if not _valide(part):
        return "–"
    p = part * 100
    if 0 < abs(p) < 0.005:
        return f"<{INSECABLE}0,01{FINE}%"
    d = 1 if abs(p) >= 1 else 2
    return f"{nombre(p, d, d)}{FINE}%"


# Le PIB par habitant s'écrit en entier : l'écart entre deux pays proches se lit au dollar près.
PAR_HABITANT = {"pib_hab"}


def selon_unite_parties(v: float | None, unite: str, code: str | None = None) -> tuple[str, str]:
    """Une valeur d'indicateur en deux morceaux, le nombre et son unité, aux
    règles de l'écran (fmtUnite) : un tableau aligne les nombres d'un côté,
    les unités de l'autre."""
    if not _valide(v):
        return "–", ""
    if unite == "%":
        return f"{'+' if v > 0 else ''}{nombre(v, 1, 1)}", "%"
    if unite == "USD":
        if code in PAR_HABITANT:
            return nombre(v, 2), "$"
        return usd_parties(v)
    if unite == "Md USD":
        return usd_parties(v * 1e9)
    if unite == "hab/km²":
        return nombre(v, 1), "hab/km²"
    if unite == "km²":
        return nombre(v, 0), "km²"
    if unite == "habitants":
        if v >= 1_000_000:
            return nombre(v / 1_000_000, 2), f"M{INSECABLE}hab."
        return nombre(v, 0), "hab."
    return nombre(v, 2), ""


def selon_unite(v: float | None, unite: str, code: str | None = None) -> str:
    """Une valeur d'indicateur avec son unité, comme fmtUnite de l'écran."""
    return _joindre(selon_unite_parties(v, unite, code))


def entier(v: float | None) -> str:
    """Un effectif : « 3 713 »."""
    return nombre(v, 0) if _valide(v) else "–"


def date_longue(d: date | str | None) -> str:
    """« 29 mars 1974 », « 1er octobre 2026 »."""
    if not d:
        return ""
    if isinstance(d, str):
        d = date.fromisoformat(d[:10])
    jour = "1er" if d.day == 1 else str(d.day)
    return f"{jour}{INSECABLE}{MOIS[d.month - 1]} {d.year}"


def periode(p: str | None) -> str:
    """Une période fDi « 2024-03 » en « mars 2024 » ; une année reste telle quelle."""
    if not p:
        return "–"
    annee, _, mois = p.partition("-")
    if mois.isdigit() and 1 <= int(mois) <= 12:
        return f"{MOIS[int(mois) - 1]}{INSECABLE}{annee}"
    return annee
