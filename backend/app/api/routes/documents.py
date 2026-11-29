"""Les documents que la plateforme compose à la demande, en PDF.

La fiche pays d'abord : deux pays face à face, pour les missions de l'APIX à
l'étranger (app/documents/fiche_pays.py). Publique comme les données qu'elle
reprend — celles de la page Fiche Pays.
"""
from datetime import date
import unicodedata
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.documents.fiche_pays import composer, lire, nom_de_fichier, rendre

router = APIRouter(prefix="/documents", tags=["Documents"])


def _disposition(nom: str) -> str:
    """Le nom du fichier téléchargé, accents compris (RFC 6266), avec un repli
    sans accents pour les clients qui ne lisent que l'ASCII."""
    ascii_ = unicodedata.normalize("NFKD", nom).encode("ascii", "ignore").decode().replace('"', "")
    return f"attachment; filename=\"{ascii_}\"; filename*=UTF-8''{quote(nom)}"


@router.get("/fiche-pays")
async def fiche_pays_pdf(
    pays: str = Query(..., description="les deux pays, par leurs identifiants : ?pays=12,34"),
    db: AsyncSession = Depends(get_db),
):
    """La fiche pays de deux pays, en PDF, aux couleurs de la charte de l'APIX."""
    ids = [int(x) for x in pays.split(",") if x.strip().isdigit()]
    if len(ids) != 2 or ids[0] == ids[1]:
        raise HTTPException(status_code=400, detail="La fiche compare deux pays différents : ?pays=12,34")
    brut = await lire(db, ids[0], ids[1])
    if len(brut["comparaison"].get("pays") or []) < 2:
        raise HTTPException(status_code=404, detail="Pays inconnu")
    donnees = composer(brut, date.today())
    # La composition occupe le processeur une à deux secondes : hors de la
    # boucle des requêtes, qui continue de servir les autres pendant ce temps.
    pdf = await run_in_threadpool(rendre, donnees)
    return Response(content=pdf, media_type="application/pdf", headers={
        "Content-Disposition": _disposition(nom_de_fichier(donnees)),
        "Cache-Control": "no-store",
    })
