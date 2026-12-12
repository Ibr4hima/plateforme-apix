"""Les points focaux d'une fiche (entreprise, prospect), enregistrés avec elle.

Le formulaire d'une fiche envoie la liste entière de ses points focaux. Elle
remplaçait la liste en base : tout était supprimé puis recréé, sous de
nouveaux identifiants. Les échanges d'un prospect, qui citent leur
interlocuteur (prospect_echanges.point_focal_id, mis à NULL quand son point
focal disparaît), le perdaient à chaque enregistrement du prospect. Chaque
point focal garde désormais son identifiant.
"""
from __future__ import annotations

from typing import Any, Iterable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


def _identifiant(valeur: Any) -> int | None:
    try:
        return int(valeur)
    except (TypeError, ValueError):
        return None


async def synchroniser(db: AsyncSession, modele: Any, parent: str, parent_id: int,
                       liste: Iterable[dict]) -> None:
    """Remplace les points focaux de la fiche `parent_id` (colonne `parent` du
    `modele`) par `liste` : envoyé avec son identifiant, un point focal est mis
    à jour ; sans, ou avec celui d'une autre fiche, il est ajouté ; absent de
    la liste, il est supprimé."""
    existants = {pf.id: pf for pf in (await db.execute(
        select(modele).where(getattr(modele, parent) == parent_id))).scalars()}
    gardes: set[int] = set()
    for champs in liste:
        champs = dict(champs)
        ident = _identifiant(champs.pop("id", None))
        pf = existants.get(ident) if ident not in gardes else None
        if pf is None:
            db.add(modele(**{parent: parent_id}, **champs))
            continue
        for cle, valeur in champs.items():
            setattr(pf, cle, valeur)
        gardes.add(ident)
    for ident, pf in existants.items():
        if ident not in gardes:
            await db.delete(pf)
    await db.flush()
