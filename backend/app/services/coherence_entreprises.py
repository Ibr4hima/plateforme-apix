"""La cohérence territoriale des fiches d'entreprises : région, pôle, zones.

POURQUOI. Sur la carte du territoire, une région – et le pôle qui la
regroupe – compte les entreprises DONT LA FICHE porte cette région. Deux
écarts faussent ce compte sans bruit :

- une entreprise INSTALLÉE dans une zone d'investissement, dont la fiche porte
  une autre région que la zone – son siège, par exemple – ou aucune. Toutes
  les entreprises de la ZES de Sara sont à Kaolack ; si la fiche de l'une
  d'elles dit Dakar, elle est comptée à Dakar et manque à Kaolack ;
- une entreprise dont le pôle ne correspond pas à sa région. La liste publique
  l'affiche sous un pôle, la carte la compte dans celui de sa région.

Ce module dit ces écarts (le contrôle de l'administration) et ce que le
rattachement « installée » à une zone doit compléter ou signaler (la garde).
Il ne lit pas la base : les routes lui passent les lignes, et il reste
vérifiable sans elle.

POURQUOI « INSTALLÉE » SEULEMENT. Une entreprise installée dans une zone est
dans la région de la zone, par définition. Une entreprise « éligible » au
régime de la zone peut ne pas encore s'y trouver : on ne lui impose rien.
"""
from __future__ import annotations


def _nom(v: str | None) -> str:
    return f"« {v} »"


def constater(entreprises: list[dict], installations: list[dict]) -> list[dict]:
    """Les fiches à corriger, chacune avec ses écarts, dans l'ordre des noms.

    `entreprises` : id, nom, est_publie, region_id, region_nom, pole_id,
    pole_nom, pole_attendu_id, pole_attendu_nom – le pôle dont relève sa
    région, s'il y en a un.
    `installations` : entreprise_id, zone_nom, zone_region_id, zone_region_nom
    – ses rattachements « installée » à une zone qui a une région.
    """
    par_id = {e["id"]: e for e in entreprises}
    ecarts: dict[int, list[dict]] = {}

    for i in installations:
        e = par_id.get(i["entreprise_id"])
        if not e or i["zone_region_id"] is None or e["region_id"] == i["zone_region_id"]:
            continue
        sa = f"sa fiche indique {e['region_nom']}" if e["region_id"] else "sa fiche ne précise aucune région"
        ecarts.setdefault(e["id"], []).append({
            "type": "zone",
            "texte": f"Installée dans {_nom(i['zone_nom'])} ({i['zone_region_nom']}), mais {sa} : "
                     f"elle n'est pas comptée à {i['zone_region_nom']}.",
        })

    for e in entreprises:
        if e["region_id"] is None or e["pole_attendu_id"] is None or e["pole_id"] == e["pole_attendu_id"]:
            continue
        sa = f"sa fiche indique {_nom(e['pole_nom'])}" if e["pole_id"] else "sa fiche ne précise aucun pôle"
        ecarts.setdefault(e["id"], []).append({
            "type": "pole",
            "texte": f"Sa région, {e['region_nom']}, relève de {_nom(e['pole_attendu_nom'])}, mais {sa}.",
        })

    fiches = [{
        "id": e["id"], "nom": e["nom"], "est_publie": e["est_publie"],
        "region_nom": e["region_nom"], "pole_nom": e["pole_nom"],
        "problemes": ecarts[e["id"]],
    } for e in entreprises if e["id"] in ecarts]
    return sorted(fiches, key=lambda f: (f["nom"] or "").lower())


def accorder_a_la_zone(fiche: dict, zone: dict) -> tuple[dict, dict]:
    """Ce qu'un rattachement « installée » change à la fiche, et ce qu'il en dit.

    `fiche` : nom, region_id, region_nom, departement_id, arrondissement_id,
    pole_id, pole_nom. `zone` : nom, region_id, region_nom, departement_id,
    arrondissement_id, pole_id, pole_nom.

    Rend (les champs à mettre à jour, les messages) – `complete` quand la fiche
    a été complétée, `avertissement` quand elle contredit la zone.

    CE QUI EST VIDE SE COMPLÈTE, CE QUI EST REMPLI NE S'ÉCRASE PAS. Une région
    absente prend celle de la zone, avec son département et son arrondissement
    s'ils manquent aussi. Une région DIFFÉRENTE n'est pas corrigée d'office :
    la fiche peut avoir raison et le rattachement être une erreur. On le dit,
    et c'est à l'administrateur de trancher.

    LE PÔLE SUIT LA RÉGION, il ne se juge pas à part : la base l'impose dès que
    la région change (déclencheur trg_assign_pole). La région prise à la zone
    emporte donc le pôle de la zone, quel que fût celui de la fiche.
    """
    if zone["region_id"] is None:
        return {}, {}
    nom, zone_nom = _nom(fiche["nom"]), _nom(zone["nom"])
    maj: dict = {}
    messages: dict = {}

    if fiche["region_id"] is None:
        maj["region_id"] = zone["region_id"]
        for champ in ("departement_id", "arrondissement_id"):
            if fiche[champ] is None and zone[champ] is not None:
                maj[champ] = zone[champ]
        repris = f"région reprise de la zone ({zone['region_nom']})"
        if zone["pole_id"] is not None:
            maj["pole_id"] = zone["pole_id"]
            repris = f"région et pôle repris de la zone ({zone['region_nom']}, {zone['pole_nom']})"
        messages["complete"] = f"{nom} : {repris}."
    elif fiche["region_id"] != zone["region_id"]:
        messages["avertissement"] = (
            f"{nom} : sa fiche indique {fiche['region_nom']}, alors que {zone_nom} est à "
            f"{zone['region_nom']}. Elle n'est pas comptée à {zone['region_nom']} : corrigez sa "
            f"région si elle est bien installée dans la zone.")
        return maj, messages
    elif fiche["pole_id"] is None and zone["pole_id"] is not None:
        maj["pole_id"] = zone["pole_id"]
        messages["complete"] = f"{nom} : pôle repris de la zone ({zone['pole_nom']})."

    pole_final = maj.get("pole_id", fiche["pole_id"])
    if zone["pole_id"] is not None and pole_final is not None and pole_final != zone["pole_id"]:
        messages["avertissement"] = (
            f"{nom} : sa fiche indique {_nom(fiche['pole_nom'])}, alors que {zone_nom} relève de "
            f"{_nom(zone['pole_nom'])}.")
    return maj, messages
