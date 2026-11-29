"""Le filtre de sortie des tirets (app/core/tirets.py) : JSON et texte réécrits,
fichiers intacts, longueur du corps conservée."""
from fastapi import FastAPI
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.testclient import TestClient

from app.core.tirets import DemiCadratinMiddleware, sans_cadratin

CADRATIN, DEMI = "—", "–"


def _app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(DemiCadratinMiddleware)

    @app.get("/json")
    def json_brut():
        return {"titre": f"Sénégal {CADRATIN} 2024", "vide": CADRATIN}

    @app.get("/json-echappe")
    def json_echappe():
        return Response(content=b'{"t": "a \\u2014 b"}', media_type="application/json")

    @app.get("/flux")
    def flux():
        def morceaux():
            yield f"Première phrase {CADRATIN} "
            yield f"seconde {CADRATIN} fin."
        return StreamingResponse(morceaux(), media_type="text/plain; charset=utf-8")

    @app.get("/fichier")
    def fichier():
        return Response(content=f"x{CADRATIN}y".encode(), media_type="application/octet-stream")

    @app.get("/erreur")
    def erreur():
        return JSONResponse({"detail": f"Impossible {CADRATIN} réessayez"}, status_code=409)

    return app


def test_json_reecrit_et_longueur_conservee():
    with TestClient(_app()) as client:
        r = client.get("/json")
    assert r.json() == {"titre": f"Sénégal {DEMI} 2024", "vide": DEMI}
    assert int(r.headers["content-length"]) == len(r.content)


def test_json_forme_echappee():
    with TestClient(_app()) as client:
        r = client.get("/json-echappe")
    assert r.json() == {"t": f"a {DEMI} b"}


def test_flux_texte_reecrit():
    with TestClient(_app()) as client:
        r = client.get("/flux")
    assert r.text == f"Première phrase {DEMI} seconde {DEMI} fin."


def test_fichier_intact():
    with TestClient(_app()) as client:
        r = client.get("/fichier")
    assert r.content == f"x{CADRATIN}y".encode()


def test_erreurs_reecrites():
    with TestClient(_app()) as client:
        r = client.get("/erreur")
    assert r.status_code == 409 and r.json()["detail"] == f"Impossible {DEMI} réessayez"


def test_sans_cadratin_ne_touche_rien_d_autre():
    corps = "« Côte d'Ivoire » – 2019–2021 · 1 528 Md".encode()
    assert sans_cadratin(corps) is corps
