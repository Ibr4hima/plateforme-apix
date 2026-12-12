from datetime import date
from sqlalchemy import Column, String, Boolean, Date, Text, Integer, DateTime, TIMESTAMP, ForeignKey
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship
from app.core.database import Base


# ── Le statut d'un accord se lit dans ses dates ──────────────────────────────
# Expiré si l'échéance est passée ; sinon en vigueur si l'entrée en vigueur
# l'est ; sinon signé si la signature l'est ; aucun statut (None, NULL) si
# aucune de ces dates n'est passée. C'est la règle du site et de l'application
# (computeStatutAccord, lib/statuts.ts) et de la fiche pays en PDF. La
# plateforme ne l'enregistre plus : la colonne statut de la table recevait
# « en vigueur » à la création, quelles que soient les dates, et seule une
# tâche nocturne la passait à « expiré ». La même règle s'écrit deux fois
# ci-dessous, en Python et en SQL.

def statut_accord(date_signature: date | None, date_entree_vigueur: date | None,
                  date_expiration: date | None, jour: date | None = None) -> str | None:
    """« expire », « en_vigueur », « signe », ou None, au jour dit (aujourd'hui
    par défaut)."""
    jour = jour or date.today()
    if date_expiration and date_expiration < jour:
        return "expire"
    if date_entree_vigueur and date_entree_vigueur <= jour:
        return "en_vigueur"
    if date_signature and date_signature <= jour:
        return "signe"
    return None


def statut_accord_sql(t: str = "a") -> str:
    """La même règle en SQL, pour la table accords_traites nommée t dans la
    requête ; NULL quand l'accord n'a aucun statut."""
    return f"""CASE WHEN {t}.date_expiration < CURRENT_DATE THEN 'expire'
         WHEN {t}.date_entree_vigueur <= CURRENT_DATE THEN 'en_vigueur'
         WHEN {t}.date_signature <= CURRENT_DATE THEN 'signe' END"""


class Accord(Base):
    __tablename__ = "accords_traites"

    id                      = Column(Integer, primary_key=True, autoincrement=True)
    type_accord             = Column(String(30), nullable=False, default="tbi")  # tbi / inter
    titre                   = Column(String(500), nullable=False)
    reference               = Column(String(200))
    parties_signataires     = Column(Text)          # organisations libres (OMC, BM...)
    parties_pays_ids        = Column(ARRAY(Integer), default=[])  # FK vers ref_pays
    date_signature          = Column(Date)
    date_entree_vigueur     = Column(Date)
    date_expiration         = Column(Date)
    commentaires            = Column(Text)
    est_publie              = Column(Boolean, default=True)
    secteur_ids             = Column(ARRAY(Integer), default=[])
    branche_ids             = Column(ARRAY(Integer), default=[])
    activite_ids            = Column(ARRAY(Integer), default=[])
    created_at              = Column(TIMESTAMP(timezone=True), server_default=func.now())
    updated_at              = Column(TIMESTAMP(timezone=True), server_default=func.now())

    # Les documents d'un accord sont dans accord_fichiers. Les colonnes
    # fichier_nom, fichier_path et created_by de la table, jamais remplies,
    # ne sont plus lues : elles partent à la corbeille.
    fichiers = relationship("AccordFichier", back_populates="accord", cascade="all, delete-orphan")

    @property
    def statut(self) -> str | None:
        """Le statut du jour, calculé d'après les dates (statut_accord)."""
        return statut_accord(self.date_signature, self.date_entree_vigueur, self.date_expiration)


class AccordFichier(Base):
    __tablename__ = "accord_fichiers"

    id          = Column(Integer, primary_key=True, autoincrement=True)
    accord_id   = Column(Integer, ForeignKey("accords_traites.id", ondelete="CASCADE"), nullable=False)
    titre       = Column(String(255), nullable=False)
    nom_fichier = Column(String(255), nullable=False)
    chemin      = Column(Text, nullable=False)
    created_at  = Column(DateTime(timezone=True), server_default=func.now())

    accord = relationship("Accord", back_populates="fichiers")
