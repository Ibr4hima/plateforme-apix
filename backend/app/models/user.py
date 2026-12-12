from sqlalchemy import Column, Integer, Text, Boolean
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.sql import func
from sqlalchemy.types import TIMESTAMP
from app.core.database import Base


class User(Base):
    """Compte utilisateur authentifié (email @apix.sn + mot de passe haché).

    RBAC : `role` est stocké en base (agent / admin / admin_plus), « agent » par
    défaut — le rôle `dev` n'est jamais stocké : il est dérivé de DEV_EMAILS
    (env) à chaque requête. `modules` liste les pages d'administration qu'un
    admin_plus peut modifier (auth_users.MODULES).
    """
    __tablename__ = "users"

    id              = Column(Integer, primary_key=True, autoincrement=True)
    email           = Column(Text, nullable=False, unique=True)
    hashed_password = Column(Text, nullable=False)
    is_active       = Column(Boolean, nullable=False, default=True)
    prenom          = Column(Text)
    nom             = Column(Text)
    role            = Column(Text, nullable=False, default="agent")
    modules         = Column(ARRAY(Text), nullable=False, default=[])
    created_at      = Column(TIMESTAMP(timezone=True), server_default=func.now())
    updated_at      = Column(TIMESTAMP(timezone=True), server_default=func.now(), onupdate=func.now())


class AuthThrottle(Base):
    """Compteur anti-force-brute (par email et par IP), avec verrouillage progressif."""
    __tablename__ = "auth_throttle"

    cle               = Column(Text, primary_key=True)   # ex : login:<email> / login-ip:<ip>
    echecs            = Column(Integer, nullable=False, default=0)
    dernier_echec     = Column(TIMESTAMP(timezone=True))
    verrouille_jusqua = Column(TIMESTAMP(timezone=True))
