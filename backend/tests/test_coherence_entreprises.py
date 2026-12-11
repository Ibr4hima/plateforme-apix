"""La cohérence territoriale des fiches d'entreprises : le contrôle et la garde.

L'exemple qui a fondé la règle : la ZES de Sara est à Kaolack, toutes ses
entreprises y sont donc installées ; Kaolack compte aussi des entreprises
hors de la zone. Une fiche de la zone qui dirait Dakar manquerait à Kaolack.
"""
from app.services.coherence_entreprises import accorder_a_la_zone, constater

KAOLACK, DAKAR = 3, 1
CENTRE, NORD = 30, 10


def fiche(id, nom, region_id=None, region_nom=None, pole_id=None, pole_nom=None,
          pole_attendu_id=None, pole_attendu_nom=None, est_publie=True):
    return dict(id=id, nom=nom, est_publie=est_publie, region_id=region_id, region_nom=region_nom,
                pole_id=pole_id, pole_nom=pole_nom,
                pole_attendu_id=pole_attendu_id, pole_attendu_nom=pole_attendu_nom)


def installee(entreprise_id, zone_nom="ZES de Sara", zone_region_id=KAOLACK, zone_region_nom="Kaolack"):
    return dict(entreprise_id=entreprise_id, zone_nom=zone_nom,
                zone_region_id=zone_region_id, zone_region_nom=zone_region_nom)


# ── Le contrôle ───────────────────────────────────────────────────────────────

def test_une_entreprise_de_la_zone_qui_dit_une_autre_region_est_signalee():
    fiches = constater([fiche(1, "Sahel Agro", DAKAR, "Dakar", 1, "Pôle Dakar", 1, "Pôle Dakar")],
                       [installee(1)])
    assert len(fiches) == 1 and fiches[0]["problemes"][0]["type"] == "zone"
    texte = fiches[0]["problemes"][0]["texte"]
    assert "« ZES de Sara » (Kaolack)" in texte and "sa fiche indique Dakar" in texte
    assert "n'est pas comptée à Kaolack" in texte


def test_une_entreprise_de_la_zone_sans_region_est_signalee():
    fiches = constater([fiche(1, "Sans Région")], [installee(1)])
    assert "ne précise aucune région" in fiches[0]["problemes"][0]["texte"]


def test_une_entreprise_de_la_zone_dans_sa_region_n_est_pas_signalee():
    """Le cas normal : installée à Sara, fiche à Kaolack, pôle du Centre."""
    assert constater([fiche(1, "Sara Textile", KAOLACK, "Kaolack", CENTRE, "Pôle Centre",
                            CENTRE, "Pôle Centre")], [installee(1)]) == []


def test_une_entreprise_hors_zone_n_est_jamais_signalee_pour_la_zone():
    """Kaolack compte aussi des entreprises hors de la ZES : rien à redire."""
    assert constater([fiche(2, "Hors Zone", KAOLACK, "Kaolack", CENTRE, "Pôle Centre",
                            CENTRE, "Pôle Centre")], []) == []


def test_un_pole_qui_ne_correspond_pas_a_la_region_est_signale():
    fiches = constater([fiche(1, "Nexovia", KAOLACK, "Kaolack", NORD, "Pôle Nord", CENTRE, "Pôle Centre"),
                        fiche(2, "Synaptis", KAOLACK, "Kaolack", None, None, CENTRE, "Pôle Centre")], [])
    textes = {f["nom"]: f["problemes"][0]["texte"] for f in fiches}
    assert textes["Nexovia"] == "Sa région, Kaolack, relève de « Pôle Centre », mais sa fiche indique « Pôle Nord »."
    assert "sa fiche ne précise aucun pôle" in textes["Synaptis"]


def test_sans_region_ni_pole_attendu_le_pole_n_est_pas_juge():
    assert constater([fiche(1, "Sans Région", None, None, NORD, "Pôle Nord")], []) == []
    assert constater([fiche(2, "Région hors pôle", 99, "Ailleurs", NORD, "Pôle Nord")], []) == []


def test_les_fiches_viennent_dans_l_ordre_des_noms_avec_tous_leurs_ecarts():
    fiches = constater([fiche(1, "zeta", DAKAR, "Dakar", NORD, "Pôle Nord", 1, "Pôle Dakar"),
                        fiche(2, "Alpha", DAKAR, "Dakar", NORD, "Pôle Nord", 1, "Pôle Dakar")],
                       [installee(1)])
    assert [f["nom"] for f in fiches] == ["Alpha", "zeta"]
    assert [p["type"] for p in fiches[1]["problemes"]] == ["zone", "pole"]


# ── La garde du rattachement « installée » ────────────────────────────────────

ZONE = dict(nom="ZES de Sara", region_id=KAOLACK, region_nom="Kaolack", departement_id=31,
            arrondissement_id=311, pole_id=CENTRE, pole_nom="Pôle Centre")


def fiche_garde(**kw):
    base = dict(nom="Sara Textile", region_id=None, region_nom=None, departement_id=None,
                arrondissement_id=None, pole_id=None, pole_nom=None)
    return {**base, **kw}


def test_une_fiche_sans_region_prend_celle_de_la_zone():
    maj, messages = accorder_a_la_zone(fiche_garde(), ZONE)
    assert maj == {"region_id": KAOLACK, "departement_id": 31, "arrondissement_id": 311, "pole_id": CENTRE}
    assert messages == {"complete": "« Sara Textile » : région et pôle repris de la zone (Kaolack, Pôle Centre)."}


def test_ce_qui_est_rempli_ne_s_ecrase_pas():
    """Un département déjà saisi reste le sien ; seuls les champs vides se complètent."""
    maj, _ = accorder_a_la_zone(fiche_garde(departement_id=32), ZONE)
    assert maj["region_id"] == KAOLACK and "departement_id" not in maj


def test_la_region_prise_a_la_zone_emporte_son_pole():
    """Le pôle suit la région : la base l'imposerait de toute façon (trg_assign_pole).
    Un pôle resté sur une fiche sans région ne fait donc pas d'avertissement."""
    maj, messages = accorder_a_la_zone(fiche_garde(pole_id=NORD, pole_nom="Pôle Nord"), ZONE)
    assert maj["region_id"] == KAOLACK and maj["pole_id"] == CENTRE
    assert messages == {"complete": "« Sara Textile » : région et pôle repris de la zone (Kaolack, Pôle Centre)."}


def test_une_fiche_dans_la_bonne_region_sans_pole_prend_celui_de_la_zone():
    maj, messages = accorder_a_la_zone(fiche_garde(region_id=KAOLACK, region_nom="Kaolack"), ZONE)
    assert maj == {"pole_id": CENTRE}
    assert messages == {"complete": "« Sara Textile » : pôle repris de la zone (Pôle Centre)."}


def test_une_autre_region_n_est_pas_corrigee_mais_signalee():
    maj, messages = accorder_a_la_zone(fiche_garde(region_id=DAKAR, region_nom="Dakar"), ZONE)
    assert maj == {}
    assert messages["avertissement"].startswith("« Sara Textile » : sa fiche indique Dakar, alors que "
                                                "« ZES de Sara » est à Kaolack.")


def test_un_pole_contraire_a_la_zone_est_signale():
    maj, messages = accorder_a_la_zone(
        fiche_garde(region_id=KAOLACK, region_nom="Kaolack", pole_id=NORD, pole_nom="Pôle Nord"), ZONE)
    assert maj == {}
    assert messages == {"avertissement": "« Sara Textile » : sa fiche indique « Pôle Nord », alors que "
                                         "« ZES de Sara » relève de « Pôle Centre »."}


def test_une_fiche_en_accord_avec_la_zone_ne_change_pas():
    assert accorder_a_la_zone(fiche_garde(region_id=KAOLACK, region_nom="Kaolack",
                                          pole_id=CENTRE, pole_nom="Pôle Centre"), ZONE) == ({}, {})


def test_une_zone_sans_region_n_impose_rien():
    assert accorder_a_la_zone(fiche_garde(), {**ZONE, "region_id": None}) == ({}, {})
