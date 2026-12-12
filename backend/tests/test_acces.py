"""Le contrôle d'accès (app/core/auth.py).

Lectures confidentielles – prospects et banque de projets : un compte qui a le
module ; écrans d'administration fDi, BDEF et configuration IDE : un
administrateur de la page. Écritures d'administration : la page d'où elles se
font, que seuls dev et l'admin+ qui l'a cochée modifient. Le jeton arrive par
l'en-tête Bearer, ou, pour une lecture seulement, par le cookie de session du
site.

Aucune base n'est ouverte : les comptes d'essai remplacent la lecture des
utilisateurs, et les routes protégées refusent avant de lire quoi que ce soit.
"""
import re
import time
from pathlib import Path

import pytest
from fastapi import Depends, FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from jose import jwt

from app.core import auth
from app.core.config import get_settings

settings = get_settings()

COMPTES = {
    "agent@apix.sn":         {"role": "agent",      "modules": []},
    "admin@apix.sn":         {"role": "admin",      "modules": []},
    "adminplus@apix.sn":     {"role": "admin_plus", "modules": ["bdef"]},
    "dev@apix.sn":           {"role": "dev",        "modules": []},
    "restreint@apix.sn":     {"role": "restreint",  "modules": ["statistiques"]},
    "restreint-pro@apix.sn": {"role": "restreint",  "modules": ["prospects"]},
}


def jeton(email: str, expire_dans: int = 3600) -> str:
    return jwt.encode({"email": email, "exp": int(time.time()) + expire_dans},
                      settings.AUTH_SECRET, algorithm="HS256")


@pytest.fixture
def controle(monkeypatch):
    """AUTH_ENFORCED=true, et les comptes d'essai à la place de la base."""
    monkeypatch.setattr(settings, "AUTH_ENFORCED", True)

    async def charger(email: str) -> dict:
        if email not in COMPTES:
            raise auth.HTTPException(status_code=401, detail="Compte inconnu ou désactivé.")
        return {"email": email, **COMPTES[email]}

    monkeypatch.setattr(auth, "_load_user", charger)


# ── Les dépendances, sur une application minimale ────────────────────────────

def _mini() -> TestClient:
    app = FastAPI()

    @app.get("/module", dependencies=[Depends(auth.require_module("prospects"))])
    def lecture_module():
        return {"ok": True}

    @app.post("/module", dependencies=[Depends(auth.require_module("prospects"))])
    def ecriture_module():
        return {"ok": True}

    @app.get("/admin/bdef", dependencies=[Depends(auth.require_admin_read("bdef"))])
    def page_bdef():
        return {"ok": True}

    @app.get("/admin/prospects", dependencies=[Depends(auth.require_admin_read("prospects"))])
    def page_prospects():
        return {"ok": True}

    @app.get("/admin/fdi-projets", dependencies=[Depends(auth.require_admin_read("fdi-projets"))])
    def page_fdi():
        return {"ok": True}

    @app.post("/admin/bdef", dependencies=[Depends(auth.require_admin_write("bdef"))])
    def modifier_bdef():
        return {"ok": True}

    @app.post("/admin/prospects", dependencies=[Depends(auth.require_admin_write("prospects"))])
    def modifier_prospects():
        return {"ok": True}

    return TestClient(app)


def _statut(client: TestClient, methode: str, chemin: str, email: str | None = None,
            par: str = "entete") -> int:
    entetes, cookies = {}, {}
    if email:
        if par == "entete":
            entetes["Authorization"] = f"Bearer {jeton(email)}"
        else:
            cookies[par] = jeton(email)
    client.cookies.clear()
    for nom, valeur in cookies.items():
        client.cookies.set(nom, valeur)
    return client.request(methode, chemin, headers=entetes).status_code


def test_mode_demo_tout_passe():
    client = _mini()
    for chemin in ("/module", "/admin/bdef", "/admin/fdi-projets"):
        assert client.get(chemin).status_code == 200
    for chemin in ("/module", "/admin/bdef", "/admin/prospects"):
        assert client.post(chemin).status_code == 200


def test_sans_jeton_401(controle):
    client = _mini()
    for chemin in ("/module", "/admin/bdef", "/admin/prospects"):
        assert _statut(client, "GET", chemin) == 401


@pytest.mark.parametrize("email,attendu", [
    ("agent@apix.sn", 200), ("admin@apix.sn", 200), ("adminplus@apix.sn", 200),
    ("dev@apix.sn", 200), ("restreint@apix.sn", 403), ("restreint-pro@apix.sn", 200),
    ("inconnu@apix.sn", 401),
])
def test_module_prospects(controle, email, attendu):
    assert _statut(_mini(), "GET", "/module", email) == attendu


@pytest.mark.parametrize("chemin,email,attendu", [
    # admin : les pages de la liste en lecture seule, pas les autres
    ("/admin/prospects", "admin@apix.sn", 200),
    ("/admin/bdef", "admin@apix.sn", 403),
    # admin_plus : ses pages cochées seulement
    ("/admin/bdef", "adminplus@apix.sn", 200),
    ("/admin/fdi-projets", "adminplus@apix.sn", 403),
    ("/admin/prospects", "adminplus@apix.sn", 403),
    # dev : toutes ; agent et ancien rôle : aucune
    ("/admin/fdi-projets", "dev@apix.sn", 200),
    ("/admin/prospects", "agent@apix.sn", 403),
    ("/admin/bdef", "restreint@apix.sn", 403),
])
def test_pages_admin(controle, chemin, email, attendu):
    assert _statut(_mini(), "GET", chemin, email) == attendu


@pytest.mark.parametrize("chemin,email,attendu", [
    # admin : lit la page Prospects, n'en modifie aucune
    ("/admin/prospects", "admin@apix.sn", 403),
    ("/admin/bdef", "admin@apix.sn", 403),
    # admin_plus : modifie ses pages cochées, pas les autres
    ("/admin/bdef", "adminplus@apix.sn", 200),
    ("/admin/prospects", "adminplus@apix.sn", 403),
    # dev : toutes ; agent et ancien rôle : aucune
    ("/admin/prospects", "dev@apix.sn", 200),
    ("/admin/bdef", "agent@apix.sn", 403),
    ("/admin/prospects", "restreint-pro@apix.sn", 403),
    ("/admin/bdef", None, 401),
])
def test_ecriture_pages_admin(controle, chemin, email, attendu):
    assert _statut(_mini(), "POST", chemin, email) == attendu


@pytest.mark.parametrize("cookie", ["__Secure-authjs.session-token", "authjs.session-token"])
def test_cookie_pour_une_lecture(controle, cookie):
    client = _mini()
    assert _statut(client, "GET", "/module", "agent@apix.sn", par=cookie) == 200
    assert _statut(client, "GET", "/module", "restreint@apix.sn", par=cookie) == 403


def test_cookie_jamais_pour_une_ecriture(controle):
    client = _mini()
    assert _statut(client, "POST", "/module", "agent@apix.sn", par="authjs.session-token") == 401
    assert _statut(client, "POST", "/module", "agent@apix.sn") == 200


def test_entete_invalide_ne_retombe_pas_sur_le_cookie(controle):
    client = _mini()
    client.cookies.set("authjs.session-token", jeton("agent@apix.sn"))
    r = client.get("/module", headers={"Authorization": "Bearer pas-un-jeton"})
    assert r.status_code == 401


def test_cookie_expire(controle):
    client = _mini()
    client.cookies.set("authjs.session-token", jeton("agent@apix.sn", expire_dans=-60))
    assert client.get("/module").status_code == 401


# ── Les routes de l'application ──────────────────────────────────────────────

def _app():
    from app.main import app
    return app


def _controles(route: APIRoute) -> set[tuple[str, str]]:
    """(contrôle, page ou module) de toutes les dépendances d'une route."""
    vus = set()

    def parcourir(dep):
        for d in dep.dependencies:
            nom = getattr(d.call, "__qualname__", "")
            for fabrique in ("require_module", "require_admin_read", "require_admin_write"):
                if nom == f"{fabrique}.<locals>._dep":
                    cellules = [c.cell_contents for c in (d.call.__closure__ or ())
                                if isinstance(c.cell_contents, str)]
                    vus.add((fabrique, cellules[0] if cellules else "?"))
            if nom in ("require_admin", "get_current_user", "vue_admin"):
                vus.add((nom, ""))
            parcourir(d)

    parcourir(route.dependant)
    return vus


def _routes(prefixe: str):
    return [r for r in _app().routes if isinstance(r, APIRoute) and r.path.startswith(prefixe)]


@pytest.mark.parametrize("prefixe,controle_attendu", [
    ("/api/v1/prospects", ("require_module", "prospects")),
    ("/api/v1/projets", ("require_module", "opportunites")),
    ("/api/v1/fdi/classification", ("require_admin_read", "fdi")),
    ("/api/v1/fdi/projets", ("require_admin_read", "fdi-projets")),
    ("/api/v1/fdi/arbitrage", ("require_admin_read", "fdi-projets")),
    ("/api/v1/fdi/entreprises", ("require_admin_read", "fdi-projets")),
    ("/api/v1/fdi/referentiels", ("require_admin_read", "fdi-projets")),
    ("/api/v1/fdi/lignes-supprimees", ("require_admin_read", "fdi-projets")),
    ("/api/v1/fdi/signaux-investisseurs", ("require_admin_read", "fdi-projets")),
    ("/api/v1/fdi/captures", ("require_admin_read", "fdi-projets")),
    ("/api/v1/bdef/imports", ("require_admin_read", "bdef")),
    ("/api/v1/bdef/verification", ("require_admin_read", "bdef")),
    ("/api/v1/ide/sync-prod/config", ("require_admin_read", "ide")),
    ("/api/v1/ide/rafraichir/config", ("require_admin_read", "ide")),
])
def test_routes_reservees(prefixe, controle_attendu):
    routes = _routes(prefixe)
    assert routes, f"aucune route sous {prefixe}"
    for r in routes:
        assert controle_attendu in _controles(r), f"{sorted(r.methods)} {r.path}"


def test_routes_publiques_restent_ouvertes():
    """Ce que lisent l'accueil, la fiche pays et la page IDE ne change pas."""
    for prefixe in ("/api/v1/fdi/public", "/api/v1/bdef/secteurs", "/api/v1/bdef/valeurs",
                    "/api/v1/ide/cnuced", "/api/v1/dashboard/stats"):
        routes = [r for r in _routes(prefixe) if "GET" in r.methods]
        assert routes, f"aucune route sous {prefixe}"
        for r in routes:
            assert not _controles(r), f"{r.path} : {_controles(r)}"


def test_detail_des_projets_retire_du_tableau_de_bord():
    assert not _routes("/api/v1/dashboard/tables/projets-detail")


def test_routes_refusent_sans_compte(controle):
    """Sur l'application réelle : refus avant toute lecture de la base."""
    client = TestClient(_app())
    for chemin in ("/api/v1/prospects", "/api/v1/prospects/cartes", "/api/v1/prospects/1/echanges",
                   "/api/v1/prospects/echanges/1/fichiers/1/download",
                   "/api/v1/projets/cartes", "/api/v1/projets/1", "/api/v1/projets/1/fichiers/1/download",
                   "/api/v1/fdi/arbitrage", "/api/v1/fdi/classification", "/api/v1/fdi/captures/serie",
                   "/api/v1/fdi/signaux-investisseurs", "/api/v1/bdef/imports",
                   "/api/v1/bdef/verification", "/api/v1/ide/sync-prod/config"):
        assert client.get(chemin).status_code == 401, chemin
    agent = {"Authorization": f"Bearer {jeton('agent@apix.sn')}"}
    for chemin in ("/api/v1/fdi/arbitrage", "/api/v1/bdef/imports", "/api/v1/ide/sync-prod/config"):
        assert client.get(chemin, headers=agent).status_code == 403, chemin
    dev = {"Authorization": f"Bearer {jeton('dev@apix.sn')}"}
    r = client.get("/api/v1/ide/sync-prod/config", headers=dev)
    assert r.status_code == 200 and set(r.json()) == {"configured"}


# ── Les écritures : chacune exige la page d'où elle se fait ─────────────────

# La page d'administration de chaque écriture, d'après l'écran qui la fait.
# L'ordre compte : le premier motif qui convient l'emporte.
PAGE_DES_ECRITURES = [
    (r"/accords", "accords"),
    (r"/auth/users", "utilisateurs"),
    (r"/bdef", "bdef"),
    (r"/code-investissement|/modalites-application", "code-investissement"),
    (r"/entreprises/ref/(?:regions|departements|arrondissements)", "geo"),
    (r"/entreprises/ref/(?:branches|activites)", "naema"),
    (r"/entreprises", "entreprises"),
    (r"/evenements", "evenements"),
    (r"/fdi/(?:captures|projets|arbitrage|lignes-supprimees|signaux-investisseurs)", "fdi-projets"),
    (r"/fdi", "fdi"),
    (r"/ide", "ide"),
    (r"/lexique", "lexique"),
    (r"/nace|/statistiques", "statistiques"),
    (r"/opportunites|/projets", "opportunites"),
    (r"/prospects", "prospects"),
    (r"/ref-pays", "ref-pays"),
    (r"/zones-types", "gestion-zones"),
]
# Les seules écritures sans contrôle : se connecter, demander un compte (validé
# ensuite par un administrateur), interroger l'assistant.
ECRITURES_PUBLIQUES = {"/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/assistant/chat"}


def _page_attendue(chemin: str) -> str | None:
    for motif, page in PAGE_DES_ECRITURES:
        if re.match(rf"/api/v1(?:{motif})(?:/|$)", chemin):
            return page
    return None


def test_chaque_ecriture_exige_sa_page():
    from app.api.routes.auth_users import MODULES
    ecritures = [r for r in _app().routes if isinstance(r, APIRoute)
                 and set(r.methods) & {"POST", "PUT", "PATCH", "DELETE"}]
    assert len(ecritures) > 150
    for r in ecritures:
        quoi = f"{sorted(r.methods)} {r.path}"
        if r.path in ECRITURES_PUBLIQUES:
            assert not _controles(r), quoi
            continue
        page = _page_attendue(r.path)
        assert page in MODULES, f"{quoi} : aucune page d'administration attendue"
        controles = _controles(r)
        assert {p for c, p in controles if c == "require_admin_write"} == {page}, f"{quoi} : {controles}"
        assert ("require_admin", "") not in controles, f"{quoi} : require_admin en double"


def test_ecritures_refusees_avant_la_base(controle):
    """Sur l'application réelle : un refus tombe avant toute lecture de la base ;
    un compte autorisé passe le contrôle et bute ensuite sur l'identifiant
    invalide (422) – toujours sans base."""
    client = TestClient(_app())
    for methode, chemin, email, attendu in [
        ("DELETE", "/api/v1/accords/x", None, 401),
        ("DELETE", "/api/v1/accords/x", "agent@apix.sn", 403),
        ("DELETE", "/api/v1/accords/x", "admin@apix.sn", 403),       # lit la page, ne la modifie pas
        ("DELETE", "/api/v1/accords/x", "adminplus@apix.sn", 403),   # page non cochée
        ("DELETE", "/api/v1/accords/x", "dev@apix.sn", 422),
        ("POST", "/api/v1/bdef/importer", "adminplus@apix.sn", 422),  # sa page
        ("POST", "/api/v1/bdef/importer", "admin@apix.sn", 403),
        ("DELETE", "/api/v1/prospects/x", "admin@apix.sn", 403),
        ("DELETE", "/api/v1/prospects/x", "dev@apix.sn", 422),
        ("DELETE", "/api/v1/entreprises/ref/regions/x", "adminplus@apix.sn", 403),
        ("PATCH", "/api/v1/auth/users/x", "adminplus@apix.sn", 403),
        ("PATCH", "/api/v1/auth/users/x", "dev@apix.sn", 422),
    ]:
        assert _statut(client, methode, chemin, email) == attendu, f"{methode} {chemin} {email}"
    # Une écriture ne s'autorise jamais du seul cookie, même d'un compte dev
    assert _statut(client, "DELETE", "/api/v1/accords/x", "dev@apix.sn", par="authjs.session-token") == 401


# ── L'assistant ──────────────────────────────────────────────────────────────

def test_assistant_sans_prospects_ni_projets():
    from app.services.ai_assistant import _chemin_autorise
    for chemin in ("/prospects", "/prospects/12", "/prospects/12/echanges", "/projets",
                   "/projets/cartes", "/projets/devises", "/dashboard/tables/projets-detail",
                   "/bdef/imports", "/bdef/verification", "/ide/sync-prod/config",
                   "/ide/rafraichir/config", "/fdi/arbitrage", "/auth/users"):
        assert not _chemin_autorise(chemin), chemin
    for chemin in ("/statistiques/pays", "/bdef/valeurs", "/bdef/secteurs", "/dashboard/stats",
                   "/dashboard/tables/entreprises-par-region", "/opportunites/potentialites",
                   "/ide/cnuced", "/zones-types/poles"):
        assert _chemin_autorise(chemin), chemin


def test_catalogue_de_l_assistant_entierement_autorise():
    """Le catalogue décrit au modèle ne cite aucun chemin qu'il ne peut lire."""
    from app.services.ai_assistant import CATALOGUE, SYSTEME_BASE, _chemin_autorise
    chemins = set(re.findall(r"(?<![\w/.])(/[a-z][a-z0-9_\-/{}<>]*)", CATALOGUE)) - {"/api/v1"}
    assert len(chemins) > 40
    for c in chemins:
        assert _chemin_autorise(c), c
    assert "/prospects" not in SYSTEME_BASE and "/projets" not in SYSTEME_BASE


# ── Le même partage que le site ──────────────────────────────────────────────

FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"


def _liste_ts(source: str, motif: str) -> tuple[str, ...]:
    m = re.search(motif + r"\s*=\s*\[([^\]]*)\]", source)
    assert m, motif
    return tuple(re.findall(r'"([^"]+)"', m.group(1)))


@pytest.mark.skipif(not FRONTEND.exists(), reason="le site n'est pas dans cette copie")
def test_pages_admin_en_lecture_comme_le_site():
    auth_gate = (FRONTEND / "lib" / "authGate.ts").read_text(encoding="utf-8")
    proxy = (FRONTEND / "proxy.ts").read_text(encoding="utf-8")
    assert _liste_ts(auth_gate, r"ADMIN_PAGES_LECTURE") == auth.ADMIN_PAGES_LECTURE
    assert _liste_ts(proxy, r"const lecture") == auth.ADMIN_PAGES_LECTURE
    for nom in auth._COOKIES_SESSION:
        assert f'"{nom}"' in proxy, nom
