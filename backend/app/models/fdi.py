from sqlalchemy import Column, Integer, SmallInteger, Text, ForeignKey, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.types import TIMESTAMP

from app.core.database import Base


# ── Classification sectorielle fDi Markets ────────────────────────────────────
# 37 secteurs → 270 sous-secteurs, et 17 « business activities » à part.
#
# Les activités ne prolongent pas l'arbre sectoriel : elles disent ce que
# l'entreprise vient faire dans le pays (usine, siège, R&D, logistique…),
# indépendamment de son secteur. Deux tables sans lien, donc.
#
# Le schéma complet et sa justification sont dans
# database/migrations/130_fdi_classification.sql ; l'essentiel tient en une
# phrase : un libellé de sous-secteur n'identifie rien hors de son secteur —
# « Other » revient sous 24 secteurs sur 37.
class FdiSecteur(Base):
    __tablename__ = "fdi_secteurs"
    id             = Column(Integer, primary_key=True, autoincrement=True)
    code           = Column(Text, nullable=False, unique=True)
    libelle_en     = Column(Text, nullable=False, unique=True)
    libelle_fr     = Column(Text, nullable=False)
    ordre          = Column(SmallInteger, nullable=False)
    # « depot » : la ligne suit les CSV. « admin » : elle a été créée ou
    # corrigée à l'écran, et l'import ne la touche plus.
    origine        = Column(Text, nullable=False, server_default="depot")
    modifie_le     = Column(TIMESTAMP(timezone=True))
    modifie_par    = Column(Text)
    sous_secteurs  = relationship("FdiSousSecteur", back_populates="secteur",
                                  cascade="all, delete-orphan", order_by="FdiSousSecteur.ordre")


class FdiSousSecteur(Base):
    __tablename__ = "fdi_sous_secteurs"
    id              = Column(Integer, primary_key=True, autoincrement=True)
    code            = Column(Text, nullable=False, unique=True)
    # Pas d'index propre : la contrainte (secteur_id, cle_appariement)
    # commence par cette colonne et sert la clé étrangère (migration 170).
    secteur_id      = Column(Integer, ForeignKey("fdi_secteurs.id", ondelete="CASCADE"),
                             nullable=False)
    # Verbatim de la source, parenthèse de désambiguïsation comprise : c'est la
    # forme que porteront les exports de projets fDi.
    libelle_en      = Column(Text, nullable=False, unique=True)
    libelle_fr      = Column(Text, nullable=False)
    # Le même, sans la parenthèse — pour les exports qui ne la portent pas.
    libelle_en_base = Column(Text, nullable=False)
    # libelle_en_base normalisé (minuscules, sans accent, « & » → « and ») :
    # unique dans son secteur seulement, d'où la contrainte composite.
    cle_appariement = Column(Text, nullable=False)
    ordre           = Column(SmallInteger, nullable=False)
    origine         = Column(Text, nullable=False, server_default="depot")
    modifie_le      = Column(TIMESTAMP(timezone=True))
    modifie_par     = Column(Text)
    secteur         = relationship("FdiSecteur", back_populates="sous_secteurs")

    __table_args__ = (
        UniqueConstraint("secteur_id", "cle_appariement", name="uq_fdi_sous_secteur_cle"),
    )


class FdiActivite(Base):
    __tablename__ = "fdi_activites"
    id              = Column(Integer, primary_key=True, autoincrement=True)
    code            = Column(Text, nullable=False, unique=True)
    libelle_en      = Column(Text, nullable=False, unique=True)
    libelle_fr      = Column(Text, nullable=False)
    cle_appariement = Column(Text, nullable=False, unique=True)
    ordre           = Column(SmallInteger, nullable=False)
    origine         = Column(Text, nullable=False, server_default="depot")
    modifie_le      = Column(TIMESTAMP(timezone=True))
    modifie_par     = Column(Text)


class FdiSignal(Base):
    """Signaux d'investisseur : où en est l'intention, pas ce qui est annoncé.

    La nomenclature la plus prospective de fDi — elle ne décrit pas un projet
    mais une entreprise qui pourrait en annoncer un. Seule des quatre à porter
    une définition : « New Personnel » ne se devine pas.
    """
    __tablename__ = "fdi_signaux"
    id              = Column(Integer, primary_key=True, autoincrement=True)
    code            = Column(Text, nullable=False, unique=True)
    libelle_en      = Column(Text, nullable=False, unique=True)
    libelle_fr      = Column(Text, nullable=False)
    # L'étiquette des cartes. Le libellé long dit le sens exact ; celui-ci le
    # dit en trois mots, là où la place manque.
    libelle_court_fr = Column(Text, nullable=False, server_default="")
    definition_en   = Column(Text, nullable=False, server_default="")
    definition_fr   = Column(Text, nullable=False, server_default="")
    cle_appariement = Column(Text, nullable=False, unique=True)
    ordre           = Column(SmallInteger, nullable=False)
    origine         = Column(Text, nullable=False, server_default="depot")
    modifie_le      = Column(TIMESTAMP(timezone=True))
    modifie_par     = Column(Text)


class FdiTypeProjet(Base):
    """Ce que le projet fait à l'existant : implantation neuve, extension, ajout.

    Décisive pour lire les chiffres : une extension prolonge un investisseur
    déjà présent — du suivi — quand une implantation nouvelle est une conquête.
    Les additionner sans les distinguer masque ce que l'agence mesure.
    """
    __tablename__ = "fdi_types_projet"
    id              = Column(Integer, primary_key=True, autoincrement=True)
    code            = Column(Text, nullable=False, unique=True)
    libelle_en      = Column(Text, nullable=False, unique=True)
    libelle_fr      = Column(Text, nullable=False)
    cle_appariement = Column(Text, nullable=False, unique=True)
    ordre           = Column(SmallInteger, nullable=False)
    origine         = Column(Text, nullable=False, server_default="depot")
    modifie_le      = Column(TIMESTAMP(timezone=True))
    modifie_par     = Column(Text)


class FdiRegionMonde(Base):
    """Les régions du monde telles que fDi les découpe — sept postes.

    Un signal d'investisseur peut viser une région plutôt qu'un pays : « Africa »,
    « Middle East ». Ce découpage est PROPRE À LA SOURCE et ne recoupe pas le
    nôtre — « Asia-Pacific » enjambe deux de nos continents, « Middle East »
    chevauche l'Asie et l'Afrique, et leur « North America » n'est pas
    l'Amérique du Nord géographique. Le ranger dans ref_groupements fausserait
    tous nos agrégats ; c'est donc une nomenclature fDi, comme les quatre autres.
    """
    __tablename__ = "fdi_regions_monde"
    id              = Column(Integer, primary_key=True, autoincrement=True)
    code            = Column(Text, nullable=False, unique=True)
    libelle_en      = Column(Text, nullable=False, unique=True)
    libelle_fr      = Column(Text, nullable=False)
    cle_appariement = Column(Text, nullable=False, unique=True)
    ordre           = Column(SmallInteger, nullable=False)
    origine         = Column(Text, nullable=False, server_default="depot")
    modifie_le      = Column(TIMESTAMP(timezone=True))
    modifie_par     = Column(Text)
