"""
Modèles SQLAlchemy partagés entre plusieurs modules.
"""
from sqlalchemy import Column, String, Boolean, Integer, SmallInteger, ForeignKey, Text, ARRAY, Numeric
from sqlalchemy.sql import func
from sqlalchemy.types import TIMESTAMP
from app.core.database import Base


class RefPays(Base):
    __tablename__ = "ref_pays"
    id               = Column(Integer, primary_key=True)
    code_iso2        = Column(String(2))
    code_iso3        = Column(String(3), unique=True)
    nom_fr           = Column(String(100))
    continent        = Column(String(50))
    region_geo       = Column(String(100))
    niveau_revenu    = Column(String(50))
    est_industrialise= Column(Boolean, default=False)
    est_emergent     = Column(Boolean, default=False)
    nom_cnuced       = Column(String(100))
    actif            = Column(Boolean, default=True)
    origine          = Column(Text)   # 'transaction' = partenaire créé à l'import
    created_at       = Column(TIMESTAMP(timezone=True), server_default=func.now())


class RefGroupement(Base):
    __tablename__ = "ref_groupements"
    id          = Column(Integer, primary_key=True)
    code        = Column(String(50), unique=True, nullable=False)
    nom_fr      = Column(String(200), nullable=False)
    nom_en      = Column(String(200))
    description = Column(Text)
    pays_ids    = Column(ARRAY(Integer), nullable=False, server_default="{}")
    created_at  = Column(TIMESTAMP(timezone=True), server_default=func.now())


class RefPaysGroupement(Base):
    __tablename__ = "ref_pays_groupements"
    pays_id       = Column(Integer, ForeignKey("ref_pays.id", ondelete="CASCADE"), primary_key=True)
    groupement_id = Column(Integer, ForeignKey("ref_groupements.id", ondelete="CASCADE"), primary_key=True)


class IdeCnucedMonde(Base):
    __tablename__ = "ide_cnuced_monde"
    id         = Column(Integer, primary_key=True)
    code       = Column(String(50), nullable=False)
    nom_fr     = Column(String(200), nullable=False)
    annee      = Column(SmallInteger, nullable=False)
    indicateur = Column(String(30), nullable=False)
    direction  = Column(String(10), nullable=False)
    categorie  = Column(String(100))
    # La somme des pays membres, la seule que lit la vue Monde. La moyenne,
    # le minimum, le maximum, la variance et l'écart type, recalculés à chaque
    # import sans être lus, ne le sont plus : ils partent à la corbeille.
    somme      = Column(Numeric(20, 4))


class StatIndicateur(Base):
    __tablename__ = "stat_indicateurs"
    code      = Column(String(50), primary_key=True)
    libelle   = Column(String(200), nullable=False)
    unite     = Column(String(50))
    categorie = Column(String(100))
    ordre     = Column(Integer, nullable=False, default=0)
    derive    = Column(Boolean, nullable=False, default=False)


class StatPays(Base):
    __tablename__ = "stat_pays"
    pays_id    = Column(Integer, ForeignKey("ref_pays.id", ondelete="CASCADE"), primary_key=True)
    annee      = Column(SmallInteger, primary_key=True)
    indicateur = Column(String(50), primary_key=True)
    valeur     = Column(Numeric(22, 4))


class StatRessource(Base):
    __tablename__ = "stat_ressources"
    nom_en  = Column(Text, primary_key=True)
    libelle = Column(Text)


class StatTransaction(Base):
    __tablename__ = "stat_transactions"
    id             = Column(Integer, primary_key=True, autoincrement=True)
    annee          = Column(SmallInteger, nullable=False)
    exportateur_id = Column(Integer, ForeignKey("ref_pays.id", ondelete="CASCADE"), nullable=False)
    importateur_id = Column(Integer, ForeignKey("ref_pays.id", ondelete="CASCADE"), nullable=False)
    ressource      = Column(Text)
    valeur         = Column(Numeric)
