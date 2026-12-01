"""La fiche pays en PDF : les nombres à la française, la mise en forme des
données (sans base), la composition Typst et la route qui sert le fichier."""
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.documents import format_fr as f
from app.documents.fiche_pays import composer, rendre

FINE, INS = " ", " "


# ─── Les nombres, comme à l'écran ────────────────────────────────────────────

@pytest.mark.parametrize("v, attendu", [
    (1.93e9, f"1,93{INS}Md{INS}$"),
    (640e3, f"640{INS}k{INS}$"),          # 0,64 M $ passe à l'unité inférieure
    (999.7e6, f"1{INS}Md{INS}$"),         # le palier se franchit à 999,5
    (18.55e6, f"18,6{INS}M{INS}$"),       # trois chiffres significatifs, arrondi au plus proche
    (-4.25e9, f"−4,25{INS}Md{INS}$"),
    (None, "–"),
])
def test_usd(v, attendu):
    assert f.usd(v) == attendu


def test_nombre_milliers_et_arrondi():
    assert f.nombre(1234567) == f"1{FINE}234{FINE}567"
    assert f.nombre(0.125, 2) == "0,13"   # au plus proche, pas au pair
    assert f.nombre(-0.004, 2) == "0"      # un négatif effacé par l'arrondi


@pytest.mark.parametrize("part, attendu", [
    (0.123, f"12,3{FINE}%"),
    (0.0003, f"0,03{FINE}%"),             # et non « 0,0 % », qui la ferait nulle
    (0.00001, f"<{INS}0,01{FINE}%"),
])
def test_pourcentage(part, attendu):
    assert f.pourcentage(part) == attendu


def test_selon_unite_parties():
    assert f.selon_unite_parties(2.64e9, "USD") == ("2,64", f"Md{INS}$")
    assert f.selon_unite_parties(18_501_984, "habitants") == ("18,5", f"M{INS}hab.")
    assert f.selon_unite_parties(None, "USD") == ("–", "")


def test_selon_unite():
    assert f.selon_unite(18_501_984, "habitants") == f"18,5{INS}M{INS}hab."
    assert f.selon_unite(196_722, "km²") == f"196{FINE}722{INS}km²"
    assert f.selon_unite(4.1, "%") == f"+4,1{FINE}%"
    assert f.selon_unite(1751.16, "USD", "pib_hab") == f"1{FINE}751,16{INS}$"


def test_dates():
    assert f.date_longue("2010-07-01") == f"1er{INS}juillet 2010"
    assert f.periode("2024-03") == f"mars{INS}2024"
    assert f.periode("2019") == "2019"


# ─── La mise en forme des données ────────────────────────────────────────────

SEN, FRA = 157, 64


def brut(fdi=True):
    """Les réponses des services de la Fiche Pays pour Sénégal × France."""
    return {
        "senegal_id": SEN,
        "comparaison": {
            "pays": [{"id": SEN, "nom": "Sénégal", "code_iso3": "SEN", "code_iso2": "SN"},
                     {"id": FRA, "nom": "France", "code_iso3": "FRA", "code_iso2": "FR"}],
            "indicateurs": [
                {"code": "population", "libelle": "Population", "unite": "habitants", "categorie": "Démographie"},
                {"code": "croissance_pib", "libelle": "Croissance du PIB", "unite": "%", "categorie": "Économie"},
                {"code": "balance_services", "libelle": "Balance des services", "unite": "USD",
                 "categorie": "Commerce extérieur"},
            ],
            "valeurs": {
                str(SEN): {"population": {"valeur": 18.5e6, "annee": 2024},
                           "balance_services": {"valeur": -1.41e9, "annee": 2023}},
                str(FRA): {"population": {"valeur": 68.4e6, "annee": 2024},
                           "balance_services": {"valeur": 34e9, "annee": 2023}},
            },
        },
        "flux": {str(SEN): {"entrant": {"valeur": 2.64e9, "annee": 2024}},
                 str(FRA): {"entrant": {"valeur": 18.4e9, "annee": 2024}}},
        "stock": {},
        "bilateral": {
            "a_vers_b": 300e6, "b_vers_a": 1.3e9, "annee_min": 2022, "annee_max": 2024,
            "par_annee": [{"annee": 2022, "a_vers_b": 90e6, "b_vers_a": 400e6},
                          {"annee": 2023, "a_vers_b": 100e6, "b_vers_a": 430e6},
                          {"annee": 2024, "a_vers_b": 110e6, "b_vers_a": 470e6}],
            "a_vers_b_dependance": 0.0003, "b_vers_a_dependance": 0.135,
            "a_vers_b_ressources": [{"ressource": f"Produit {i}", "valeur": 30e6} for i in range(10)],
            "b_vers_a_ressources": [{"ressource": "Céréales", "valeur": 1.3e9}],
            "groupements_communs": [{"code": "OIF", "nom": "Organisation internationale de la Francophonie"}],
            "accords": [{"type_accord": "tbi", "titre": "Sénégal x France", "reference": "TBI-1",
                         "date_signature": "2007-07-26", "date_entree_vigueur": "2010-07-01"}],
        },
        "fdi": {
            "projets": [
                {"entreprise": "Petit", "capex_musd": 5.0, "emplois": 10, "periode": "2020-01"},
                {"entreprise": "Inconnu", "capex_musd": None, "emplois": None, "periode": "2024-02"},
                {"entreprise": "Grand", "capex_musd": 206.0, "emplois": 57, "periode": "2019-01"},
            ],
            "signaux": [{"entreprise": "Signal", "capex_musd": None, "funding_musd": 4.35, "periode": "2015-11",
                         "destinations": [{"libelle": "Afrique"}, {"libelle": "Nigeria"}]}],
        } if fdi else None,
    }


def test_composer_senegal_x_partenaire():
    d = composer(brut(), date(2026, 11, 29))
    assert d["duo"] == "Sénégal – France"
    assert d["a"]["drapeau"] == "/ressources/drapeaux/sn.svg"
    # Les chiffres clés d'une fiche « Sénégal × X » viennent du relevé fDi
    assert [c["libelle"] for c in d["chiffres"]] == [
        "Montant des investissements", "Signaux d'investissement", "Emplois créés", "Échanges bilatéraux"]
    assert d["chiffres"][0]["valeur"] == f"211{INS}M{INS}$"
    assert d["chiffres"][0]["note"] == "France → Sénégal"
    # L'IDE ouvre le tableau ; la croissance du PIB n'y figure pas
    assert [c["nom"] for c in d["indicateurs"]] == [
        "Investissements directs étrangers", "Démographie", "Commerce extérieur"]
    # Le nombre et son unité à part, l'année une fois par ligne
    flux = d["indicateurs"][0]["lignes"][0]
    assert flux["a"] == {"nombre": "2,64", "unite": f"Md{INS}$"}
    assert flux["b"] == {"nombre": "18,4", "unite": f"Md{INS}$"}
    assert flux["annee"] == "2024"
    balance = d["indicateurs"][2]["lignes"][0]
    assert balance["a"] == {"nombre": "−1,41", "unite": f"Md{INS}$"} and balance["annee"] == "2023"
    # Les accords, avec leur statut du jour
    assert d["accords"][0]["statut"] == "en_vigueur"
    assert d["accords"][0]["statut_libelle"] == "En vigueur"   # les mots de la fiche accord du site
    assert d["accords"][0]["titre"] == "Traité bilatéral d'investissement · Sénégal – France"


def test_annee_ecrite_une_fois():
    """Deux millésimes différents s'écrivent dans l'ordre des colonnes ; une
    valeur manquante n'en donne pas."""
    b = brut()
    b["comparaison"]["valeurs"][str(FRA)]["population"]["annee"] = 2023
    population = composer(b, date(2026, 11, 29))["indicateurs"][1]["lignes"][0]
    assert population["annee"] == "2024 · 2023"
    b["comparaison"]["valeurs"][str(FRA)].pop("population")
    population = composer(b, date(2026, 11, 29))["indicateurs"][1]["lignes"][0]
    assert population["annee"] == "2024" and population["b"] == {"nombre": "–", "unite": ""}


def test_composer_echanges():
    e = composer(brut(), date(2026, 11, 29))["echanges"]
    assert e["periode"] == "2022–2024"
    assert e["ab"]["note"] == f"Part de marché : 0,03{FINE}%"
    # Les dernières années, en millions de dollars (l'unité est dans l'intitulé)
    assert e["recentes"]["ab"] == ["90", "100", "110"]
    assert e["balance"]["faveur"] == 1 and e["balance"]["montant"] == f"+1{INS}Md{INS}$"
    # Huit produits, puis le reste en une ligne, et le total ; en millions de
    # dollars et en pour cent, les unités dans les intitulés
    ab = e["composition"]["ab"]
    assert len(ab["lignes"]) == 8
    assert ab["lignes"][0] == {"ressource": "Produit 0", "montant": "30", "part": "10,0"}
    assert ab["reste"] == {"libelle": "2 autres produits", "montant": "60", "part": "20,0"}
    assert ab["total"] == "300"
    # La courbe : graduations rondes, de 0 au sommet
    graduations = e["courbe"]["graduations"]
    assert graduations[0] == {"y": 0, "texte": "0"} and graduations[-1]["y"] == pytest.approx(1)


def test_composer_fdi_les_plus_recents():
    """Deux parties : les projets annoncés, puis les signaux, les plus récents
    d'abord, numérotées après les échanges commerciaux (03)."""
    projets, signaux = composer(brut(), date(2026, 11, 29))["fdi"]
    assert (projets["numero"], projets["titre"]) == ("04", "Projets annoncés au Sénégal")
    assert (signaux["numero"], signaux["titre"]) == ("05", "Signaux d'investissement vers l'Afrique")
    assert [l["entreprise"] for l in projets["lignes"]] == ["Inconnu", "Petit", "Grand"]
    # Les montants en millions de dollars, sans unité : l'intitulé la porte
    assert [l["montant"] for l in projets["lignes"]] == ["–", "5", "206"]
    assert projets["compte"] == "3 projets"
    # Toutes les destinations visées, dans leur ordre – plus de « Afrique (+1) »
    assert signaux["lignes"][0]["destinations"] == ["Afrique", "Nigeria"]
    assert projets["origine"] == 1   # la France est le second pays du duo, en orange


def test_composer_fdi_dix_projets_cinq_signaux():
    b = brut()
    b["fdi"]["projets"] = [{"entreprise": f"P{i}", "capex_musd": float(i), "periode": f"20{10 + i}-0{1 + i % 9}"}
                           for i in range(14)]
    b["fdi"]["signaux"] = [{"entreprise": f"S{i}", "periode": str(2010 + i)} for i in range(8)]
    projets, signaux = composer(b, date(2026, 11, 29))["fdi"]
    assert [l["entreprise"] for l in projets["lignes"]] == [f"P{i}" for i in range(13, 3, -1)]
    assert projets["compte"] == "les 10 plus récents sur 14"
    assert [l["entreprise"] for l in signaux["lignes"]] == ["S7", "S6", "S5", "S4", "S3"]
    assert signaux["compte"] == "les 5 plus récents sur 8"
    # Les chiffres clés restent ceux de tout le relevé
    assert composer(b, date(2026, 11, 29))["chiffres"][1]["valeur"] == "8"


def test_composer_fdi_partie_vide_absente():
    b = brut()
    b["fdi"]["signaux"] = []
    parties = composer(b, date(2026, 11, 29))["fdi"]
    assert [p["titre"] for p in parties] == ["Projets annoncés au Sénégal"]


def test_composer_sans_senegal():
    b = brut(fdi=False)
    b["senegal_id"] = 999
    d = composer(b, date(2026, 11, 29))
    assert d["fdi"] == []
    assert d["chiffres"][0]["libelle"] == "Échanges bilatéraux"


# ─── Le PDF ──────────────────────────────────────────────────────────────────

def test_rendre_un_pdf():
    pdf = rendre(composer(brut(), date(2026, 11, 29)))
    assert pdf.startswith(b"%PDF")
    assert len(pdf) > 20_000


def test_seules_les_polices_de_la_charte():
    """Un signe absent des polices de la charte ferait appel, sans un mot, aux
    polices de secours de Typst (Libertinus, DejaVu) : le PDF n'en contient
    aucune."""
    import re
    pdf = rendre(composer(brut(), date(2026, 11, 29)))
    polices = {p.decode() for p in re.findall(rb"/BaseFont\s*/[A-Z]{6}\+([A-Za-z-]+)", pdf)}
    assert polices and all(p.startswith(("GoogleSans-", "Anton-", "Exo-")) for p in polices), polices


def _titres(pdf: bytes) -> set[str]:
    """Les titres (/Title) écrits dans le PDF, chaînes littérales ou UTF-16."""
    import re
    titres = set()
    for brut in re.findall(rb"/Title\s*(\((?:[^)\\]|\\.)*\)|<[0-9A-Fa-f]+>)", pdf):
        if brut.startswith(b"<"):
            octets = bytes.fromhex(brut[1:-1].decode())
            titres.add(octets[2:].decode("utf-16-be") if octets[:2] == b"\xfe\xff" else octets.decode("latin-1"))
        else:
            titres.add(brut[1:-1].decode("latin-1"))
    return titres


def test_signets():
    """Chaque partie est un signet du PDF."""
    pdf = rendre(composer(brut(), date(2026, 11, 29)))
    assert b"/Outlines" in pdf
    titres = {t.replace("’", "'") for t in _titres(pdf)}
    for signet in ("01 Synthèse", "04 Projets annoncés au Sénégal", "05 Signaux d'investissement vers l'Afrique"):
        assert signet in titres, (signet, titres)
    # Plus de partie « Sources et notes » : chaque partie porte sa source
    assert "Sources et notes" not in titres


def test_sources_sous_les_titres():
    """Chaque partie porte sa source sous son titre ; le site de la base des
    échanges est un lien du PDF."""
    d = composer(brut(), date(2026, 11, 29))
    assert d["sources"]["indicateurs"] == {"nom": "CNUCED"}
    assert d["sources"]["echanges"] == {"nom": "resourcetrade.earth", "lien": "https://resourcetrade.earth"}
    assert d["sources"]["fdi"] == {"nom": "fDi Markets"}
    assert b"https://resourcetrade.earth" in rendre(d)


def test_route(monkeypatch):
    from app.api.routes import documents
    from app.core.database import get_db

    async def lire_factice(db, a, b):
        return brut()

    monkeypatch.setattr(documents, "lire", lire_factice)
    app = FastAPI()
    app.include_router(documents.router)
    app.dependency_overrides[get_db] = lambda: None
    with TestClient(app) as client:
        r = client.get("/documents/fiche-pays?pays=157,64")
        assert r.status_code == 200
        assert r.headers["content-type"] == "application/pdf"
        assert r.content.startswith(b"%PDF")
        disposition = r.headers["content-disposition"]
        assert 'filename="Fiche pays Senegal - France.pdf"' in disposition
        assert "filename*=UTF-8''Fiche%20pays%20S%C3%A9n%C3%A9gal%20-%20France.pdf" in disposition
        assert client.get("/documents/fiche-pays?pays=157").status_code == 400
        assert client.get("/documents/fiche-pays?pays=157,157").status_code == 400
