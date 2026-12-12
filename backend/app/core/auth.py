"""
Authentification NextAuth — validation JWT côté backend.

Le frontend (Next.js + NextAuth v5) signe un JWT avec AUTH_SECRET (HS256).
Le backend le revalide avec ce même secret ; aucun appel à Azure AD n'est requis.

Le jeton arrive de deux façons :
- l'en-tête Authorization: Bearer, que le site joint à ses écritures
  (lib/authHeaders) et le rendu serveur à ses lectures (lib/api) ;
- le cookie de session du site, pour les lectures seulement (GET, HEAD). Le
  site et l'API partagent la même origine : une liste chargée sans en-tête, un
  lien de téléchargement ou la visionneuse le portent d'office, alors qu'un
  lien ne peut pas porter d'en-tête.
Une écriture exige l'en-tête : le cookie part aussi avec une requête qu'une
autre page aurait forgée, l'en-tête jamais.

Tant que AUTH_ENFORCED=false (mode démo), les dépendances ne vérifient rien.
"""

from typing import Optional
from fastapi import Depends, HTTPException, Query, Request
from jose import JWTError, jwt
import bcrypt

from app.core.config import get_settings

settings = get_settings()

_ALGORITHM = "HS256"


# Hachage des mots de passe — bcrypt appelé directement (passlib n'est plus
# maintenu et plante avec bcrypt >= 4.1). bcrypt ignore tout au-delà de
# 72 octets : on tronque explicitement pour rester déterministe.
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8")[:72], (hashed or "").encode("utf-8"))
    except Exception:
        return False


def role_for_email(email: str) -> str:
    """Rôle par défaut à la création du compte (dev/admin via env, sinon agent)."""
    e = (email or "").strip().lower()
    if e in settings.dev_emails_list:
        return "dev"
    if e in settings.admin_emails_list:
        return "admin_plus"
    return "agent"


def verify_nextauth_token(token: str) -> dict:
    try:
        payload = jwt.decode(
            token,
            settings.AUTH_SECRET,
            algorithms=[_ALGORITHM],
            options={"verify_aud": False},
        )
        return payload
    except JWTError as exc:
        raise HTTPException(status_code=401, detail=f"Token invalide : {exc}")


# ── Dependencies FastAPI ──────────────────────────────────────────────────────
#
# RBAC à quatre rôles :
#   dev        → accès total (emails DEV_EMAILS, jamais stocké en base)
#   admin_plus → les pages d'administration cochées dans users.modules
#                (auth_users.MODULES), en lecture et en modification
#   admin      → les pages d'administration de ADMIN_PAGES_LECTURE, en lecture
#   agent      → tous les modules, sans l'administration
# Un compte d'un ancien rôle (« restreint ») n'a que les modules de sa liste.
#
# Les contrôles, chacun le miroir de celui du site :
#   require_module(slug)      → un module protégé (prospects, opportunités…) :
#                               moduleAutorise (lib/authGate.ts)
#   require_admin             → un administrateur, quelle que soit la page
#   require_admin_read(slug)  → une page d'administration : pageAdminAccessible
#                               (lib/authGate.ts) et src/proxy.ts
#   require_admin_write(slug) → la modification d'une page d'administration :
#                               dev, ou admin_plus qui l'a cochée ; le rôle
#                               admin ne fait que lire (LectureSeule, côté site)
# Chaque écriture d'administration exige require_admin_write, avec la page d'où
# elle se fait ; require_admin ne garde plus que des lectures réservées aux
# administrateurs.
#
# Tant que AUTH_ENFORCED=False (mode démo), les dépendances laissent tout
# passer avec un utilisateur dev fictif. AUTH_ENFORCED=true active la
# vérification réelle.

_DEV_USER = {"email": "dev@apix.sn", "role": "dev", "modules": []}

# Les cookies de session NextAuth : préfixés __Secure- en HTTPS, sans préfixe
# en développement – les mêmes que lit src/proxy.ts.
_COOKIES_SESSION = ("__Secure-authjs.session-token", "authjs.session-token")

# Les pages d'administration ouvertes au rôle admin, en lecture seule : la
# liste ADMIN_PAGES_LECTURE de lib/authGate.ts et celle de src/proxy.ts.
ADMIN_PAGES_LECTURE = ("evenements", "accords", "entreprises", "gestion-zones", "opportunites", "prospects")


def _extract_token(request: Request) -> Optional[str]:
    """Le jeton de la requête : l'en-tête Authorization: Bearer, sinon, pour
    une lecture, le cookie de session du site. Un en-tête Bearer présent fait
    foi, même invalide : il n'y a pas de repli silencieux sur le cookie."""
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:]
    if request.method in ("GET", "HEAD"):
        for nom in _COOKIES_SESSION:
            jeton = request.cookies.get(nom)
            if jeton:
                return jeton
    return None


async def _load_user(email: str) -> dict:
    """Recharge rôle et modules depuis la base à chaque requête : la révocation
    d'un accès par un admin prend effet immédiatement, sans attendre l'expiration
    du JWT. Le rôle dev (env) prime toujours sur la base."""
    from sqlalchemy import select, func as sqlfunc
    from app.core.database import AsyncSessionLocal
    from app.models.user import User

    e = (email or "").strip().lower()
    if e in settings.dev_emails_list:
        return {"email": e, "role": "dev", "modules": []}
    async with AsyncSessionLocal() as db:
        res = await db.execute(select(User).where(sqlfunc.lower(User.email) == e))
        user = res.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Compte inconnu ou désactivé.")
    role = "admin_plus" if e in settings.admin_emails_list else (user.role or "agent")
    return {"email": e, "role": role, "modules": list(user.modules or [])}


async def get_current_user(request: Request) -> dict:
    if not settings.AUTH_ENFORCED:
        return _DEV_USER
    token = _extract_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="Authentification requise.")
    payload = verify_nextauth_token(token)
    email = payload.get("email")
    if not email:
        raise HTTPException(status_code=401, detail="Token sans identité.")
    return await _load_user(email)


async def require_authenticated(current_user: dict = Depends(get_current_user)) -> dict:
    return current_user


def module_autorise(current_user: dict, slug: str) -> bool:
    """Accès à un module protégé : les quatre rôles les ont tous ; un compte
    d'un ancien rôle, ceux de sa liste."""
    if not settings.AUTH_ENFORCED:
        return True
    if current_user.get("role") in ("dev", "admin", "admin_plus", "agent"):
        return True
    return slug in (current_user.get("modules") or [])


def require_module(slug: str):
    """Fabrique de dépendance : lecture d'un module protégé `slug`."""
    async def _dep(current_user: dict = Depends(get_current_user)) -> dict:
        if not module_autorise(current_user, slug):
            raise HTTPException(status_code=403, detail=f"Accès au module « {slug} » non autorisé.")
        return current_user
    return _dep


async def require_admin(current_user: dict = Depends(get_current_user)) -> dict:
    """Accès aux pages/API d'administration (lecture) : admin, admin_plus, dev."""
    if settings.AUTH_ENFORCED and current_user.get("role") not in ("admin", "admin_plus", "dev"):
        raise HTTPException(status_code=403, detail="Accès réservé aux administrateurs.")
    return current_user


async def vue_admin(
    request: Request,
    admin: bool = Query(False, description="la vue de l'administration, fiches non publiées comprises "
                                           "(réservée aux administrateurs)"),
) -> bool:
    """Le paramètre ?admin=true des listes publiques. Il montre aussi ce qui
    n'est pas publié : comme les autres routes d'administration, il exige un
    administrateur. Sans lui, la liste publique reste ouverte à tous."""
    if admin:
        await require_admin(await get_current_user(request))
    return admin


def peut_lire_admin(current_user: dict, slug: str) -> bool:
    """Accès à une page admin : dev toutes, admin celles de ADMIN_PAGES_LECTURE,
    admin_plus celles cochées."""
    if not settings.AUTH_ENFORCED:
        return True
    role = current_user.get("role")
    if role == "dev":
        return True
    if role == "admin":
        return slug in ADMIN_PAGES_LECTURE
    return role == "admin_plus" and slug in (current_user.get("modules") or [])


def require_admin_read(slug: str):
    """Fabrique de dépendance : lecture de la page admin `slug`."""
    async def _dep(current_user: dict = Depends(get_current_user)) -> dict:
        if not peut_lire_admin(current_user, slug):
            raise HTTPException(status_code=403, detail=f"Accès à la page d'administration « {slug} » non autorisé.")
        return current_user
    return _dep


def peut_editer_admin(current_user: dict, slug: str) -> bool:
    """Droit d'écriture sur une page admin : dev, ou admin_plus avec la page cochée."""
    if not settings.AUTH_ENFORCED:
        return True
    role = current_user.get("role")
    if role == "dev":
        return True
    return role == "admin_plus" and slug in (current_user.get("modules") or [])


def require_admin_write(slug: str):
    """Fabrique de dépendance : écriture sur la page admin `slug`."""
    async def _dep(current_user: dict = Depends(get_current_user)) -> dict:
        if not peut_editer_admin(current_user, slug):
            raise HTTPException(status_code=403, detail=f"Modification non autorisée sur « {slug} ».")
        return current_user
    return _dep
