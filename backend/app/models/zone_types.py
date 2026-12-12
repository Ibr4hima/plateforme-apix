"""
Le modèle des pôles territoires. Les zones elles-mêmes (table zones) se lisent
et s'écrivent en SQL, dans app/api/routes/zones_types.py : les anciennes
tables zones_zes, zones_zai et zones_zfi, et leurs modèles, ont disparu.
"""
from sqlalchemy import Column, String, Integer, Text, ARRAY
from sqlalchemy.sql import func
from sqlalchemy.types import TIMESTAMP
from app.core.database import Base


# ── Pôles territoires ─────────────────────────────────────────────────────────
class PoleTerritoire(Base):
    __tablename__ = "poles_territoires"

    id              = Column(Integer, primary_key=True, autoincrement=True)
    pole_territoire = Column(String(200), nullable=False, unique=True)
    region_ids      = Column(ARRAY(Integer), default=[])
    localisation    = Column(String(500))
    description     = Column(Text)
    created_at      = Column(TIMESTAMP(timezone=True), server_default=func.now())
