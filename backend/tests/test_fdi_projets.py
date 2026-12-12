"""Lecture des lignes de projets fDi : ce qui se résout, ce qui se refuse.

Les valeurs testées ici sont celles relevées sur une capture réelle de l'onglet
« Project database », périmètre Sénégal. Elles ne sont pas inventées : chaque
cas correspond à une ligne que l'import devra traiter.
"""
import asyncio
import csv
from types import SimpleNamespace

import pytest

from app.services.fdi_projets import (
    LigneInvalide,
    est_tronque,
    lire_date,
    lire_entier,
    lire_montant,
    normaliser,
    rapprocher,
)


@pytest.fixture(scope="module")
def sous_secteurs():
    with open("scripts/fdi/fdi_sous_secteurs.csv", encoding="utf-8") as f:
        return list(csv.DictReader(f))


# ── Montants et effectifs ─────────────────────────────────────────────────────

def test_l_asterisque_marque_une_estimation():
    assert lire_montant("* $9.60m") == (9.60, True)
    assert lire_montant("$9.98m") == (9.98, False)


def test_l_estimation_se_juge_champ_par_champ():
    """ACWA Power : 800 M$ déclarés, 773 emplois estimés — sur la même ligne.

    C'est la raison d'être des deux drapeaux distincts : un seul, porté par la
    ligne, aurait forcé à qualifier d'estimé un montant qui ne l'est pas.
    """
    assert lire_montant("$800.00m") == (800.0, False)
    assert lire_entier("* 773") == (773, True)


def test_une_valeur_absente_n_est_pas_estimee():
    """Le drapeau reste nul quand la valeur l'est : « estimé » ne veut rien dire
    sans montant, et un `false` laisserait croire à une donnée déclarée."""
    assert lire_montant(None) == (None, None)
    assert lire_montant("-") == (None, None)
    assert lire_entier(None) == (None, None)


def test_les_echelles_sont_ramenees_au_million():
    assert lire_montant("$1.50bn") == (1500.0, False)
    assert lire_montant("* $500k") == (0.5, True)


def test_un_montant_illisible_est_refuse():
    """Mieux vaut un import qui s'arrête qu'un montant inventé."""
    with pytest.raises(LigneInvalide):
        lire_montant("environ dix millions")


# ── Dates ─────────────────────────────────────────────────────────────────────

def test_la_source_ne_donne_que_le_mois():
    assert lire_date("Jun 2026") == (2026, 6)
    assert lire_date("Dec 2025") == (2025, 12)


def test_une_date_future_est_acceptee():
    """fDi date les ANNONCES : un projet annoncé pour 2026 est normal, et
    aucune contrainte ne doit l'interdire."""
    assert lire_date("May 2026")[0] == 2026


def test_une_date_sans_annee_est_refusee():
    with pytest.raises(LigneInvalide):
        lire_date("Juin")


# ── Troncature et rapprochement ───────────────────────────────────────────────

def test_la_troncature_se_detecte_dans_ses_deux_graphies():
    assert est_tronque("Banque de développp…")
    assert est_tronque("Industries Chimique...")
    assert not est_tronque("ACWA Power")


def test_la_normalisation_ignore_la_ponctuation_coupee():
    """La troncature tombe souvent au milieu d'un mot ou d'une ponctuation :
    comparer les chaînes brutes échouerait sur « Pesticide, fertilisers & … »."""
    assert normaliser("Pesticide, fertilisers & …") == "pesticide fertilisers and"


def test_un_libelle_tronque_se_resout_dans_son_secteur(sous_secteurs):
    chimie = [s for s in sous_secteurs if s["secteur_code"] == "chemicals"]
    verdict, trouves = rapprocher("Pesticide, fertilisers & …", chimie)
    assert verdict == "unique"
    assert trouves[0]["libelle_en"] == "Pesticide, fertilisers & other agricultural chemicals"


def test_deux_candidats_ne_sont_jamais_departages(sous_secteurs):
    """L'invariant qui protège la base : face à un doute, on ne devine pas.

    « Pipeline transportation… » vaut pour le pétrole brut comme pour le gaz.
    La ligne repartira sans rattachement, avec son texte brut, pour arbitrage.
    """
    transport = [s for s in sous_secteurs if s["secteur_code"] == "transportation_and_warehousing"]
    verdict, trouves = rapprocher("Pipeline transportation…", transport)
    assert verdict == "ambigu"
    assert len(trouves) == 2


def test_un_libelle_inconnu_est_signale(sous_secteurs):
    """Si fDi introduit un poste que nous n'avons pas, il faut le savoir — pas
    le rattacher au voisin le plus proche."""
    verdict, trouves = rapprocher("Quantum teleportation services", sous_secteurs)
    assert verdict == "aucun" and trouves == []


# ── Empreinte : ce qui décide si une saisie humaine survit à un réimport ──────

def test_l_empreinte_compare_des_nombres_pas_du_texte():
    """Régression. La base rend un Decimal(« 9.60 ») là où la source donne 9.6.

    Comparées en texte, ces deux valeurs déclaraient le projet « différent » à
    chaque réimport : la description saisie à la main était effacée, et
    l'arbitrage d'entreprise perdu. Le défaut a été trouvé en rejouant un import
    réel, pas en relisant le code.
    """
    from decimal import Decimal
    from app.services.fdi_projets import empreinte
    depuis_la_base = empreinte(2026, 5, "Banque de dévelo…", "Financial services",
                               "Retail banking", Decimal("9.60"), 27, "New")
    depuis_la_source = empreinte(2026, 5, "Banque de dévelo…", "Financial services",
                                 "Retail banking", 9.6, 27, "New")
    assert depuis_la_base == depuis_la_source


def test_l_empreinte_distingue_deux_projets_reellement_differents():
    """Les trois lignes Indorama d'octobre 2025 ne diffèrent que par leur montant
    et leur type : l'empreinte doit les séparer, sinon une description migrerait
    de l'une à l'autre."""
    from app.services.fdi_projets import empreinte
    base = dict(annee=2025, mois=10, entreprise="Industries Chimiq…", secteur="Chemicals",
                sous_secteur="Pesticide, fertilisers …", type_projet="New")
    a = empreinte(**base, capex=70.0, emplois=93)
    b = empreinte(**{**base, "type_projet": "Expansion"}, capex=105.0, emplois=139)
    assert a != b


def test_l_empreinte_ignore_les_variations_de_graphie():
    """Une capture à une autre largeur coupe le libellé ailleurs — mais tant que
    le préfixe conservé est le même, il s'agit du même projet."""
    from app.services.fdi_projets import empreinte
    a = empreinte(2026, 6, "AVCI Global", "Textiles", "Clothing & clothing a…", 9.98, 200, "New")
    b = empreinte(2026, 6, "AVCI  Global", "Textiles", "clothing & CLOTHING a…", 9.98, 200, "New")
    assert a == b


def test_le_csv_versionne_est_lisible_et_ordonne():
    """La première page du relevé Sénégal, et son ordre.

    Ce test épinglait autrefois le nom de la première entreprise et le type de
    la sixième ligne. Deux projets de juillet 2026 se sont insérés en tête et
    ont décalé tout le reste : les deux repères sont tombés d'un coup, alors
    que le relevé était juste. On vérifie donc ce qui NE bouge pas quand la
    source grandit — la forme de la page et l'ordre des dates — plutôt qu'un
    contenu à telle position.
    """
    from app.services.fdi_projets import lire_lot_csv, lire_date, DOSSIER_PROJETS
    lignes = lire_lot_csv(DOSSIER_PROJETS / "senegal_p01.csv")
    assert len(lignes) == 15
    assert [l["ligne"] for l in lignes] == list(range(1, 16))
    dates = [lire_date(l["date"]) for l in lignes]
    assert dates == sorted(dates, reverse=True), "la page 1 n'est pas du plus récent au plus ancien"


# ── Pays : la correspondance anglais → référentiel ────────────────────────────

@pytest.fixture(scope="module")
def pays():
    from app.services.fdi_projets import lire_pays_csv
    return lire_pays_csv()


def test_la_correspondance_pays_est_explicite(pays):
    """fDi nomme en anglais, le référentiel en français : c'est une table, pas
    une ressemblance de chaînes."""
    assert pays[normaliser("Turkey")] == "TUR"
    assert pays[normaliser("Senegal")] == "SEN"
    assert pays[normaliser("United States")] == "USA"


def test_deux_pays_proches_ne_se_confondent_pas(pays):
    """La raison d'être de la table : « Niger » et « Nigeria » sont à deux
    lettres l'un de l'autre, et un projet attribué au mauvais pays serait une
    erreur invisible."""
    assert pays[normaliser("Niger")] == "NER"
    assert pays[normaliser("Nigeria")] == "NGA"


def test_une_graphie_variante_vise_le_meme_pays(pays):
    """La source change de graphie avec le temps ; le code ISO, lui, ne bouge
    pas — c'est par lui que passe le rattachement."""
    assert pays[normaliser("Türkiye")] == pays[normaliser("Turkey")]
    assert pays[normaliser("Ivory Coast")] == pays[normaliser("Côte d'Ivoire")]


def test_un_pays_inconnu_n_est_pas_devine():
    """Une graphie que la nomenclature ne connaît pas ressort nulle et signalée,
    jamais rattachée au voisin le plus proche.

    L'exemple est volontairement SYNTHÉTIQUE. Il portait Taiwan, jusqu'à ce que
    Taiwan entre au relevé (page 168) et donc à la nomenclature : le test s'est
    mis à échouer alors que la règle qu'il défend n'avait pas bougé. Un vrai
    pays finit toujours par arriver ; seul un libellé qui ne peut pas exister
    chez fDi garde ce test stable."""
    from app.services.fdi_projets import _pays, lire_pays_csv
    ident, motif = _pays("Pays Imaginaire", lire_pays_csv(), {"CHN": 1})
    assert ident is None and motif == "hors correspondance"


def test_taiwan_est_rattache_et_non_confondu_avec_la_chine():
    """Hon Hai investit depuis Taiwan en Égypte (page 168). La ligne se rattache
    à TWN — surtout pas à CHN, que le préfixe ne désigne pas et que la migration
    139 se garde bien de confondre avec elle."""
    from app.services.fdi_projets import _pays, lire_pays_csv
    ident, motif = _pays("Taiwan", lire_pays_csv(), {"TWN": 7, "CHN": 1})
    assert (ident, motif) == (7, None)


def test_un_pays_connu_absent_du_referentiel_est_distingue():
    """L'autre échec possible, qui n'appelle pas la même correction : le CSV
    connaît le pays, mais ref_pays ne le porte pas encore."""
    from app.services.fdi_projets import _pays, lire_pays_csv
    ident, motif = _pays("Turkey", lire_pays_csv(), {})
    assert ident is None and motif == "TUR absent de ref_pays"


# ── Page publique : le sens de lecture ────────────────────────────────────────

def test_le_sens_choisit_quel_pays_est_observe():
    """« Destination » observe le pays d'arrivée et montre les pays d'origine en
    face ; « Source » fait l'inverse. C'est toute la bascule de la page."""
    from app.services.fdi_projets import sens_de_lecture as _sens
    assert _sens("destination") == ("pays_dest", "pays_source")
    assert _sens("source") == ("pays_source", "pays_dest")


def test_un_sens_inconnu_retombe_sur_la_destination():
    """Une URL bricolée ne doit pas casser la page : le sens par défaut est
    celui qui intéresse l'APIX, ce que le Sénégal reçoit."""
    from app.services.fdi_projets import sens_de_lecture as _sens
    assert _sens("n'importe quoi") == ("pays_dest", "pays_source")


def test_les_filtres_multiples_se_separent_par_barre_verticale():
    """La virgule et le point-virgule apparaissent dans les libellés eux-mêmes
    (« Pesticide, fertilisers & … ») : les prendre pour séparateurs couperait
    un secteur en deux filtres qui ne trouveraient rien."""
    from app.services.fdi_projets import filtres_multiples as _liste
    assert _liste("Produits chimiques|Services financiers") == ["Produits chimiques", "Services financiers"]
    assert _liste("Pesticide, fertilisers & other agricultural chemicals") == \
        ["Pesticide, fertilisers & other agricultural chemicals"]
    assert _liste(None) == [] and _liste("") == []


def test_plusieurs_zones_reunissent_leurs_pays_sans_doublon():
    """Deux régions, ou une région et son continent, rendent la RÉUNION de
    leurs pays, chacun une seule fois : un projet n'a qu'une destination, et un
    pays compté deux fois doublerait ses projets."""
    from types import SimpleNamespace as Rang

    from app.api.routes.fdi_public import _membres
    rangs = [Rang(nom_fr="Sénégal", region_geo="Afrique de l'Ouest", continent="Afrique"),
             Rang(nom_fr="Ghana", region_geo="Afrique de l'Ouest", continent="Afrique"),
             Rang(nom_fr="Kenya", region_geo="Afrique de l'Est", continent="Afrique")]
    assert _membres(rangs, ["Afrique de l'Ouest"]) == ["Ghana", "Sénégal"]
    assert _membres(rangs, ["Afrique de l'Ouest", "Afrique de l'Est"]) == ["Ghana", "Kenya", "Sénégal"]
    assert _membres(rangs, ["Afrique", "Afrique de l'Ouest"]) == ["Ghana", "Kenya", "Sénégal"]
    assert _membres(rangs, ["Atlantide"]) == []


def test_plusieurs_pays_se_filtrent_d_une_seule_condition():
    """« Sénégal|Ghana » : les deux pays dans une même condition ANY, et non
    deux conditions qui, liées par un ET, ne laisseraient aucun projet."""
    from app.api.routes.fdi_public import _conditions
    contexte, _, params = _conditions("pays_dest", ["Sénégal", "Ghana"], None, None,
                                      None, None, None, None, None)
    assert sum("ANY(:pays)" in c for c in contexte) == 1
    assert params["pays"] == ["Sénégal", "Ghana"]


# ── Variantes de graphie : quand fDi se contredit lui-même ────────────────────

def test_la_source_ecrit_deux_fois_le_meme_poste():
    """Régression, relevée sur la page 2 du Sénégal.

    Le classeur de classification écrit « Computing infrastucture », la table
    des projets « Computing infrastructure ». Le libellé de la nomenclature
    reste verbatim — c'est la source — et la variante s'ajoute comme second
    chemin vers le même poste.
    """
    from app.services.fdi_projets import lire_variantes
    variantes = lire_variantes()
    codes = [c for c, _ in variantes.get("sous", [])]
    assert "communications__computing_infrastucture_providers_data_p" in codes


def test_deux_graphies_du_meme_poste_ne_font_pas_une_ambiguite():
    """L'ambiguïté, c'est deux POSTES possibles — pas deux libellés d'un seul.

    Sans cette distinction, ajouter une variante rendrait indécidable ce qui
    l'était parfaitement.
    """
    candidats = [
        {"id": 68, "libelle_en": "Computing infrastucture providers, data processing"},
        {"id": 68, "libelle_en": "Computing infrastructure providers, data processing"},
    ]
    verdict, trouves = rapprocher("Computing infrastruc…", candidats)
    assert verdict == "unique" and trouves[0]["id"] == 68


def test_deux_postes_distincts_restent_ambigus():
    """Le garde-fou de la règle précédente : des identifiants différents
    n'autorisent toujours aucune devinette."""
    candidats = [{"id": 1, "libelle_en": "Pipeline transportation of crude oil"},
                 {"id": 2, "libelle_en": "Pipeline transportation of natural gas"}]
    verdict, trouves = rapprocher("Pipeline transportation…", candidats)
    assert verdict == "ambigu" and len(trouves) == 2


def test_la_page_2_est_lisible_et_ordonnee():
    from app.services.fdi_projets import lire_lot_csv, DOSSIER_PROJETS
    lignes = lire_lot_csv(DOSSIER_PROJETS / "senegal_p02.csv")
    assert len(lignes) == 15
    assert [l["ligne"] for l in lignes] == list(range(1, 16))
    # Le milliard de DP World, déclaré ; ses 3 000 emplois, estimés. On le
    # cherche par son NOM et non à son rang : le rang bouge dès que la source
    # ajoute un projet plus récent, et un test qui casse alors ne signale rien.
    dp = next(l for l in lignes if l["entreprise"] == "DP World")
    assert lire_montant(dp["capex"]) == (1200.0, False)
    assert lire_entier(dp["emplois"]) == (3000, True)


def test_les_pages_relevees_sont_lisibles():
    """Chaque page est un lot de quinze lignes, rangs 1 à 15 : c'est ce que la
    source pagine, et ce sur quoi la préservation des saisies s'appuie. La
    numérotation doit rester continue — une page sautée passerait inaperçue."""
    from app.services.fdi_projets import lire_lot_csv, DOSSIER_PROJETS
    pages = sorted(DOSSIER_PROJETS.glob("senegal_p*.csv"))
    assert [p.name for p in pages] == [f"senegal_p{n:02d}.csv" for n in range(1, len(pages) + 1)]
    for chemin in pages:
        lignes = lire_lot_csv(chemin)
        assert [l["ligne"] for l in lignes] == list(range(1, len(lignes) + 1))
    # Quinze lignes par page, sauf la dernière que la source ne remplit pas.
    tailles = [len(lire_lot_csv(p)) for p in pages]
    assert set(tailles[:-1]) == {15} and 1 <= tailles[-1] <= 15
    # Le compte annoncé par fDi pour le périmètre Sénégal. Une page relevée
    # deux fois, ou une ligne oubliée, se verrait ici. Il monte quand la source
    # publie : 235 au relevé initial, 237 depuis les deux projets de juillet
    # 2026 (Axian/Yas et SYGMA), relevés le 7 septembre 2026.
    assert sum(tailles) == 237

    # L'ordre du relevé, d'un bout à l'autre : du plus récent au plus ancien.
    # C'est lui qui donne son sens au rang, et c'est ce qu'une insertion faite
    # au mauvais endroit briserait — sans qu'aucun autre contrôle le voie.
    from app.services.fdi_projets import lire_date
    dates = [lire_date(l["date"]) for p in pages for l in lire_lot_csv(p)]
    assert dates == sorted(dates, reverse=True), "le relevé Sénégal n'est plus dans l'ordre"


def test_la_source_ecrit_la_cote_d_ivoire_sans_apostrophe(pays):
    """Relevé page 3 : fDi écrit « Côte d Ivoire ». La normalisation retire la
    ponctuation avant de comparer, donc les trois graphies mènent au même pays."""
    assert pays[normaliser("Côte d Ivoire")] == "CIV"


def test_un_pays_tronque_se_resout_par_prefixe(pays):
    """Relevé page 11 : la colonne Source est tronquée comme les autres —
    « Republic of the C… ». Un seul pays commence ainsi, on tranche."""
    from app.services.fdi_projets import _pays
    ref = {c: 1 for c in pays.values()}
    assert _pays("Republic of the C…", pays, ref) == (1, None)


def test_un_prefixe_de_pays_ambigu_est_refuse(pays):
    """« Turk… » vaut pour la Turquie comme pour le Turkménistan : la ligne
    entre avec son texte brut plutôt qu'avec un pays inventé."""
    from app.services.fdi_projets import _pays
    ref = {c: 1 for c in pays.values()}
    assert _pays("Turk…", pays, ref) == (None, "préfixe ambigu")


# ── Le relevé Afrique ─────────────────────────────────────────────────────────

def test_les_pages_afrique_sont_lisibles():
    """Sur mille cent vingt-six pages annoncées par la source, c'est le seul
    contrôle qui verra une page sautée ou relevée deux fois.

    La pagination peut comporter des TROUS, mais seulement déclarés : une page
    tout entière occupée par un pays déjà relevé pour lui-même n'a aucune ligne
    à porter ici. Un trou non déclaré, lui, ne se distingue pas d'un oubli —
    c'est justement ce que ce test doit refuser.

    Une page peut aussi être incomplète, pour la même raison, et ses rangs
    sauter : le rang est celui de la ligne CHEZ fDi, pas un numéro d'ordre.
    """
    import re
    from app.services.fdi_projets import (lire_lot_csv, lire_lacunes,
                                          DOSSIER_PROJETS, LIGNES_PAR_PAGE)
    # Tri NUMÉRIQUE : par nom, « p100 » se rangerait entre « p10 » et « p11 »,
    # et la continuité paraîtrait rompue là où elle ne l'est pas.
    pages = sorted(DOSSIER_PROJETS.glob("afrique_p*.csv"),
                   key=lambda c: int(re.search(r"_p(\d+)$", c.stem).group(1)))
    numeros = [int(re.search(r"_p(\d+)$", c.stem).group(1)) for c in pages]
    lacunes = lire_lacunes().get("afrique", {})
    absentes = {p for p, r in lacunes.items() if r is None}
    attendus = [n for n in range(1, max(numeros) + 1) if n not in absentes]
    assert numeros == attendus, (
        f"pages manquantes : {sorted(set(attendus) - set(numeros))} · "
        f"pages en trop : {sorted(set(numeros) - set(attendus))}")
    assert not (absentes - set(range(1, max(numeros) + 1))), \
        "une page déclarée absente est hors du relevé"

    for chemin, n in zip(pages, numeros):
        lignes = lire_lot_csv(chemin)
        rangs = [l["ligne"] for l in lignes]
        assert rangs == sorted(rangs) and len(set(rangs)) == len(rangs), chemin.name
        assert 1 <= min(rangs) and max(rangs) <= LIGNES_PAR_PAGE, chemin.name
        # Une page courte au MILIEU du relevé doit s'expliquer : soit la page
        # suivante est tout entière absente et celle-ci finit sur le trou, soit
        # les rangs qui manquent sont déclarés. Sinon c'est un oubli.
        if len(lignes) < LIGNES_PAR_PAGE and n != max(numeros):
            manquants = set(range(1, LIGNES_PAR_PAGE + 1)) - set(rangs)
            declares = lacunes.get(n) or set()
            assert (n + 1) in absentes or manquants <= declares, (
                f"{chemin.name} : rangs {sorted(manquants)} absents et non déclarés "
                f"dans fdi_pages_absentes.csv")


def test_le_nom_d_une_page_dit_son_lot():
    """Le libellé du lot est la clé d'idempotence : deux pages qui le
    partageraient s'écraseraient l'une l'autre au réimport. Une page de mise à
    jour ne doit donc jamais porter le nom d'une page du relevé."""
    from pathlib import Path
    from app.services.fdi_projets import decrire_page, cle_page, LigneInvalide
    assert decrire_page(Path("senegal_p01.csv")) == ("Sénégal reçoit · page 01", "Sénégal", "destination")
    assert decrire_page(Path("senegal_source_p01.csv")) == ("Sénégal investit · page 01", "Sénégal", "source")
    assert decrire_page(Path("afrique_p1126.csv")) == ("Afrique reçoit · page 1126", "Afrique", "destination")
    assert decrire_page(Path("afrique_maj20261012_p01.csv")) == (
        "Afrique reçoit · relevé du 12/10/2026 · page 01", "Afrique", "destination")
    assert decrire_page(Path("senegal_maj20261012_source_p02.csv")) == (
        "Sénégal investit · relevé du 12/10/2026 · page 02", "Sénégal", "source")
    for nom in ("afrique_maj20261332_p01.csv", "releve.csv", "afrique_p.csv"):
        with pytest.raises(LigneInvalide):
            decrire_page(Path(nom))
    # Le relevé d'origine avant ses mises à jour ; « p10 » après « p2 ».
    noms = ["afrique_maj20261012_p02.csv", "afrique_p10.csv", "afrique_maj20261012_p01.csv",
            "afrique_p2.csv"]
    assert [n for n in sorted(noms, key=lambda n: cle_page(Path(n)))] == [
        "afrique_p2.csv", "afrique_p10.csv", "afrique_maj20261012_p01.csv",
        "afrique_maj20261012_p02.csv"]


def test_les_series_de_mise_a_jour_ne_relevent_que_la_nouveaute():
    """Une série de mise à jour reprend la liste fDi triée par DATE, depuis la
    première page jusqu'à la première ligne déjà relevée, exclue.

    D'où ce qu'elle doit montrer : des pages numérotées sans trou depuis 1, des
    rangs continus depuis 1, quinze lignes par page sauf la dernière, des dates
    qui ne remontent jamais — et aucune ligne plus ancienne que la plus récente
    du relevé qu'elle complète. Une ligne plus ancienne voudrait dire qu'on a
    dépassé la frontière et repris ce qui était déjà en base."""
    from collections import defaultdict
    from app.services.fdi_projets import (DOSSIER_PROJETS, NOM_PAGE, LIGNES_PAR_PAGE,
                                          lire_lot_csv, lire_date)
    colonnes = ("date", "parent", "entreprise", "source", "dest", "secteur", "sous_secteur",
                "activite", "capex", "emplois", "type")
    series: dict = defaultdict(dict)
    releves: dict = defaultdict(list)
    deja: dict = defaultdict(set)
    for chemin in DOSSIER_PROJETS.glob("*.csv"):
        m = NOM_PAGE.match(chemin.stem)
        assert m, chemin.name
        cle = (m["perimetre"], bool(m["sens"]))
        if m["maj"]:
            series[cle + (m["maj"],)][int(m["page"])] = lire_lot_csv(chemin)
        else:
            for l in lire_lot_csv(chemin):
                releves[cle].append(lire_date(l["date"]))
                deja[cle].add(tuple(l[c] for c in colonnes))
    assert series, "aucune série de mise à jour"
    for (perimetre, source, maj), pages in sorted(series.items()):
        nom = f"{perimetre}_maj{maj}"
        assert sorted(pages) == list(range(1, len(pages) + 1)), f"{nom} : pages {sorted(pages)}"
        tailles = [len(pages[n]) for n in sorted(pages)]
        assert set(tailles[:-1]) <= {LIGNES_PAR_PAGE} and 1 <= tailles[-1] <= LIGNES_PAR_PAGE, nom
        dates = []
        for n in sorted(pages):
            assert [l["ligne"] for l in pages[n]] == list(range(1, len(pages[n]) + 1)), f"{nom} p{n}"
            dates += [lire_date(l["date"]) for l in pages[n]]
        assert dates == sorted(dates, reverse=True), f"{nom} : les dates remontent"
        assert min(dates) >= max(releves[(perimetre, source)]), (
            f"{nom} : une ligne est plus ancienne que le relevé — la série a dépassé "
            "la première ligne déjà relevée")
        # Le mois ne suffit pas à fixer la frontière : la première ligne déjà
        # relevée peut être du même mois que la dernière ligne neuve. Aucune
        # ligne de la série ne doit donc être, à l'identique, déjà au relevé.
        reprises = [(n, l["ligne"]) for n in sorted(pages) for l in pages[n]
                    if tuple(l[c] for c in colonnes) in deja[(perimetre, source)]]
        assert not reprises, f"{nom} : lignes déjà relevées {reprises}"


def test_la_serie_du_12_octobre_2026():
    """Ce que fDi montrait le 12/10/2026, liste « Dest = Africa » triée par date :
    cinquante projets d'août 2026 au-dessus d'Axian/Yas → Sénégal (juillet
    2026), la première ligne déjà relevée. Trois pages pleines et cinq lignes.

    Une seule va au Sénégal — Yassir/Kawarizmi. Elle reste dans la page
    Afrique, qui l'affichait, mais n'entre que dans le relevé du Sénégal :
    237 + 1 = 238, le compte que fDi doit montrer pour « Dest = Senegal »."""
    from app.services.fdi_projets import DOSSIER_PROJETS, lire_lot_csv, ecarter_deja_releves
    afrique = [l for n in range(1, 5)
               for l in lire_lot_csv(DOSSIER_PROJETS / f"afrique_maj20261012_p{n:02d}.csv")]
    assert len(afrique) == 50
    assert {l["date"] for l in afrique} == {"Aug 2026"}
    gardees, ecartees = ecarter_deja_releves(afrique, "Afrique", "destination")
    assert len(gardees) == 49 and [l["entreprise"] for l in ecartees] == ["Kawarizmi"]
    senegal = lire_lot_csv(DOSSIER_PROJETS / "senegal_maj20261012_p01.csv")
    cles = ("date", "parent", "entreprise", "source", "dest", "secteur", "sous_secteur",
            "activite", "capex", "emplois", "type")
    assert [tuple(l[c] for c in cles) for l in senegal] == [tuple(ecartees[0][c] for c in cles)]
    base = sum(len(lire_lot_csv(p)) for p in DOSSIER_PROJETS.glob("senegal_p*.csv"))
    assert base + len(senegal) == 238


def test_le_senegal_ne_peut_pas_entrer_deux_fois_dans_les_totaux():
    """Le Sénégal est relevé pays par pays. S'il revenait par le relevé
    continental, ses projets seraient comptés deux fois — et le faux total ne
    se verrait qu'au moment où quelqu'un le citerait.

    Le tri se fait à l'ÉCRITURE, pas à la transcription : une ligne sénégalaise
    a le droit de figurer dans un fichier de page « Afrique », puisque la page
    l'affichait. Ce qu'elle n'a pas le droit de faire, c'est d'entrer dans le
    lot. C'est donc le filtre qu'on éprouve ici, et non l'absence des lignes.
    """
    from app.services.fdi_projets import ecarter_deja_releves, EXCLUS
    assert "senegal" in EXCLUS["Afrique"]
    lignes = [{"ligne": 1, "dest": "Nigeria"}, {"ligne": 2, "dest": "Senegal"},
              {"ligne": 3, "dest": " senegal "}, {"ligne": 4, "dest": "Seychelles"}]
    gardees, ecartees = ecarter_deja_releves(lignes, "Afrique", "destination")
    assert [l["ligne"] for l in gardees] == [1, 4]
    assert [l["ligne"] for l in ecartees] == [2, 3]
    # Dans un relevé « Source = Sénégal », le Sénégal n'est pas ce qu'on compte :
    # écarter ses lignes de destination n'aurait aucun sens.
    assert ecarter_deja_releves(lignes, "Afrique", "source")[1] == []
    # Et le relevé du Sénégal lui-même n'exclut rien.
    assert ecarter_deja_releves(lignes, "Sénégal", "destination")[1] == []


def test_toute_lacune_porte_son_motif_et_reste_dans_les_bornes():
    """Un trou dans le relevé est une affirmation : « la source montrait quelque
    chose ici, et nous savons quoi ». Sans motif écrit, ce n'est plus qu'un
    manque qu'on n'ose plus toucher.

    Le lecteur refuse un motif vide, une plage inversée et un rang hors page ;
    ce test vérifie surtout que le fichier livré passe ces trois portes."""
    from app.services.fdi_projets import lire_lacunes, LIGNES_PAR_PAGE
    for perimetre, pages in lire_lacunes().items():
        assert perimetre and pages, perimetre
        for page, rangs in pages.items():
            assert page >= 1
            if rangs is not None:
                assert rangs and all(1 <= r <= LIGNES_PAR_PAGE for r in rangs)


def test_une_lacune_partielle_correspond_a_ce_qui_manque_vraiment():
    """Déclarer des rangs absents qui, en fait, sont là serait pire que de ne
    rien déclarer : le fichier dirait le contraire de ce qu'il porte."""
    from app.services.fdi_projets import lire_lacunes, lire_lot_csv, DOSSIER_PROJETS
    for perimetre, pages in lire_lacunes().items():
        for page, rangs in pages.items():
            chemin = DOSSIER_PROJETS / f"{perimetre}_p{page}.csv"
            if rangs is None:
                assert not chemin.exists(), f"{chemin.name} est déclaré absent mais existe"
                continue
            assert chemin.exists(), f"{chemin.name} manque alors que seuls des rangs le sont"
            presents = {l["ligne"] for l in lire_lot_csv(chemin)}
            assert not (rangs & presents), (
                f"{chemin.name} : rangs {sorted(rangs & presents)} déclarés absents "
                "mais bien présents")


def test_les_pays_du_releve_afrique_menent_tous_a_un_seul_pays():
    """Un pays hors correspondance entrerait en base sans rattachement : la
    ligne existerait, mais aucun filtre ni aucun total ne la verrait passer.

    La colonne Source est tronquée comme les autres — « Democratic Repu… » —
    donc on applique ici la règle exacte de l'import : nom entier, sinon
    préfixe menant à UN SEUL pays. Deux candidats est un échec au même titre
    que zéro : trancher au hasard rattacherait la ligne au mauvais pays, sans
    plus rien pour le signaler."""
    from app.services.fdi_projets import lire_lot_csv, lire_pays_csv, DOSSIER_PROJETS, normaliser
    connus = lire_pays_csv()
    # Le relevé et ses séries de mise à jour : une ligne neuve se rattache par
    # la même règle que les autres.
    for chemin in sorted(DOSSIER_PROJETS.glob("afrique_*.csv")):
        for ligne in lire_lot_csv(chemin):
            for cote in ("source", "dest"):
                cle = normaliser(ligne[cote])
                if cle in connus:
                    continue
                # Plusieurs graphies du MÊME pays (« Turkey », « Türkiye ») ne
                # comptent que pour un : on compare des codes, pas des libellés.
                codes = {c for libelle, c in connus.items() if libelle.startswith(cle)}
                assert len(codes) == 1, f"{chemin.name} L{ligne['ligne']} · {ligne[cote]} → {codes or 'aucun'}"


# ── Page publique : l'ordre de la liste fDi ───────────────────────────────────

# Les trois lignes que fDi range lui-même hors de l'alphabet : chacune ouvre son
# mois avant que l'ordre reprenne à « A » (voir CLE_SOCIETE_MERE).
HORS_ALPHABET_CHEZ_FDI = {("afrique_p159", 12), ("afrique_p375", 15), ("afrique_p783", 8)}


def test_dans_un_mois_fdi_range_par_societe_mere():
    """La règle de CLE_SOCIETE_MERE, confrontée à tout le relevé : sur plus de
    onze mille paires de lignes voisines dans un même mois, seules trois la
    contredisent — toujours les mêmes, que fDi place lui-même hors de
    l'alphabet. Un écart de plus voudrait dire que la règle a dérivé, ou
    qu'une page a été mal transcrite.

    Le relevé Afrique est trié par pays de destination : un mois s'y lit donc
    pays par pays. Le relevé du Sénégal n'a qu'un pays."""
    import re
    from collections import defaultdict
    from app.api.routes.fdi_projets import cle_societe_mere
    from app.services.fdi_projets import DOSSIER_PROJETS, lire_lot_csv
    groupes = defaultdict(list)
    for motif, par_pays in (("afrique_p*.csv", True), ("senegal_p*.csv", False)):
        pages = sorted(DOSSIER_PROJETS.glob(motif),
                       key=lambda c: int(re.search(r"_p(\d+)$", c.stem).group(1)))
        for chemin in pages:
            for l in lire_lot_csv(chemin):
                groupe = (motif, l["dest"] if par_pays else "", l["date"])
                groupes[groupe].append((chemin.stem, l["ligne"], l["parent"]))
    paires = [(a, b) for g in groupes.values() for a, b in zip(g, g[1:])]
    assert len(paires) > 11_000
    a_contre_sens = {a[:2] for a, b in paires if cle_societe_mere(a[2]) > cle_societe_mere(b[2])}
    assert a_contre_sens == HORS_ALPHABET_CHEZ_FDI


def test_la_cle_ignore_casse_accents_et_traits_d_union_mais_pas_les_espaces():
    """Chaque cas départage la règle d'une voisine, et chacun est une paire de
    lignes voisines telle que fDi la range dans le relevé (page indiquée)."""
    from app.api.routes.fdi_projets import cle_societe_mere as cle
    assert cle("Blam Bank") < cle("BNP Paribas")                       # casse, p. 27
    assert cle("Génitech") < cle("Groupe Industriel …")                # accent, p. 1049
    assert cle("M4Markets") < cle("M-KOPA")                            # trait d'union, p. 803
    assert cle("Indorama") < cle("Indo-Rama Synth…")                   # trait d'union, p. 702
    assert cle("CH International …") < cle("China Communica…")         # espace, p. 293
    # L'apostrophe typographique sort de la clé avec tout ce qui n'est pas
    # ASCII ; la droite doit faire de même, ou les deux graphies d'un même nom
    # se rangeraient à deux endroits.
    assert cle("Plac’Force") == cle("Plac'Force") == "placforce"
    assert cle(None) == ""


def test_une_serie_de_mise_a_jour_suit_l_ordre_de_fdi():
    """Une série de mise à jour EST la liste fDi triée par date, tous pays
    confondus : la règle doit en rendre l'ordre exact, ligne pour ligne. C'est
    celui que la vue Projets montre — août 2026 s'y ouvre sur Tetra4, puis
    ATOMIC, comme chez fDi, et non plus sur Qatari Diar, le plus gros projet
    du mois, qui n'arrive qu'en trente-huitième position."""
    from collections import defaultdict
    from app.api.routes.fdi_projets import cle_societe_mere
    from app.services.fdi_projets import DOSSIER_PROJETS, NOM_PAGE, cle_page, lire_date, lire_lot_csv
    series = defaultdict(list)
    for chemin in sorted(DOSSIER_PROJETS.glob("*_maj*.csv"), key=cle_page):
        m = NOM_PAGE.match(chemin.stem)
        series[(m["perimetre"], m["maj"], bool(m["sens"]))] += [
            (chemin.stem, l) for l in lire_lot_csv(chemin)]
    assert series

    def mois(x):
        an, m = lire_date(x[1]["date"])
        return an, m or 0

    for nom, lignes in series.items():
        # Deux tris STABLES, le second l'emportant : date décroissante, puis
        # société mère, puis l'ordre des pages — que la vue reprend par
        # (lot, rang).
        attendu = sorted(lignes, key=lambda x: cle_societe_mere(x[1]["parent"]))
        attendu = sorted(attendu, key=mois, reverse=True)
        assert [(p, l["ligne"]) for p, l in lignes] == [(p, l["ligne"]) for p, l in attendu], nom
    aout = [l["entreprise"] for _, l in series[("afrique", "20261012", False)]]
    assert aout[:2] == ["Tetra4", "ATOMIC (ATOMIC …"] and aout.index("Qatari Diar") == 37


# ── Cascade des facettes : aucune ne se filtre elle-même ─────────────────────

def _where(**kw):
    from app.api.routes.fdi_public import _filtres
    base = dict(observe="pays_dest", pays=None, annee_min=None, annee_max=None,
                secteurs=None, sous_secteurs=None, activites=None, types=None,
                recherche=None, sauf=None)
    return " ".join(_filtres(**{**base, **kw})[0])


def test_le_pays_ne_se_filtre_pas_lui_meme():
    """Compter les pays sous le filtre pays réduit la liste au pays retenu :
    les autres s'affichent au chargement puis disparaissent dès que le premier
    est sélectionné, et plus rien ne permet d'en choisir un second.

    Invisible tant qu'un seul périmètre était relevé — la liste n'avait qu'une
    ligne de toute façon. Le Sénégal et l'Algérie côte à côte l'ont révélé."""
    assert ":pays" in _where(pays="Sénégal")
    assert ":pays" not in _where(pays="Sénégal", sauf="pays")


def test_les_autres_filtres_entrent_bien_dans_le_comptage_des_pays():
    """La cascade doit rester vraie dans l'autre sens : restreindre à un
    secteur ou à une période doit retirer de la liste les pays qui n'ont rien
    annoncé là — sinon on proposerait un pays menant à zéro projet."""
    w = _where(pays="Sénégal", sauf="pays", secteurs="Caoutchouc", annee_min=2015)
    assert ":secteurs" in w and ":a0" in w


def test_chaque_facette_s_exclut_a_son_tour():
    for cle, valeur in (("secteurs", "Textiles"), ("activites", "Fabrication"),
                        ("types", "Extension")):
        assert f":{cle}" in _where(**{cle: valeur})
        assert f":{cle}" not in _where(sauf=cle, **{cle: valeur})


# ── Entreprises : quand la source se contredit sur un nom complet ────────────

def test_le_fichier_d_alias_entreprises_est_lisible():
    """Une graphie fautive corrigée se versionne dans le dépôt, pas en base :
    elle doit valoir sur une base neuve comme sur celle qui tourne."""
    from app.services.fdi_projets import lire_alias_entreprises
    lignes = lire_alias_entreprises()
    assert ("G Environment", "G Environnement") in [(a, r) for a, r, _ in lignes]


def test_chaque_fusion_porte_son_motif(tmp_path, monkeypatch):
    """Une fusion sans raison écrite est une fusion que personne n'osera
    défaire, et que personne ne saura justifier en réunion."""
    from app.services import fdi_projets as m
    f = tmp_path / "alias.csv"
    f.write_text("alias,nom_retenu,motif\nA,B,\n", encoding="utf-8")
    monkeypatch.setattr(m, "FICHIER_ALIAS_ENTREPRISES", f)
    with pytest.raises(m.LigneInvalide, match="motif"):
        m.lire_alias_entreprises()


def test_un_alias_ne_peut_pas_se_viser_lui_meme(tmp_path, monkeypatch):
    """« Nestle » → « Nestlé » ne se distinguent qu'à la normalisation près :
    la fusion serait un tour sur place, et l'entreprise retenue deviendrait sa
    propre jumelle à supprimer."""
    from app.services import fdi_projets as m
    f = tmp_path / "alias.csv"
    f.write_text("alias,nom_retenu,motif\nNestle,NESTLE,pareil\n", encoding="utf-8")
    monkeypatch.setattr(m, "FICHIER_ALIAS_ENTREPRISES", f)
    with pytest.raises(m.LigneInvalide, match="se vise lui-même"):
        m.lire_alias_entreprises()


def test_les_deux_graphies_restent_verbatim_dans_le_releve():
    """La correction se pose À CÔTÉ du relevé, jamais dedans : la page dit ce
    que fDi a publié, et le jour où la source rectifie, on saura que le
    rapprochement venait de nous."""
    from app.services.fdi_projets import lire_lot_csv, DOSSIER_PROJETS
    lignes = lire_lot_csv(DOSSIER_PROJETS / "afrique_p20.csv")
    assert lignes[2]["entreprise"] == "G Environment"
    assert lignes[3]["entreprise"] == "G Environnement"


def test_une_case_estimee_mais_vide_reste_un_vide():
    """fDi écrit « * - » : son algorithme a tourné et n'a rien produit. Le
    tiret et le tiret étoilé disent la même chose — pas de valeur.

    Refuser la ligne ferait perdre un projet réel (Altech Group au Burundi,
    page 86) pour une case que la source n'a pas remplie ; la compter comme
    zéro serait pire encore, puisqu'un effectif inconnu n'est pas un effectif
    nul. L'astérisque seule ne porte aucune information : « estimé » sans
    nombre ne se somme ni ne s'affiche."""
    from app.services.fdi_projets import lire_entier, lire_montant
    for vide in ("-", "* -", "—", "* —", "", "  ", None, "n/a"):
        assert lire_entier(vide) == (None, None), vide
        assert lire_montant(vide) == (None, None), vide
    # Et la règle ne mange pas les vraies valeurs estimées.
    assert lire_entier("* 33") == (33, True)
    assert lire_montant("* $9.60m") == (9.6, True)


# ── Corriger une ligne, en ajouter une ────────────────────────────────────────

def test_l_aller_retour_d_un_montant_ne_perd_rien():
    """L'écran de correction rend « * $9.60m » ; l'analyseur doit relire ce
    qu'il vient d'écrire. Sans cet aller-retour, corriger un seul champ d'une
    ligne réécrirait les autres avec une valeur dégradée à chaque passage."""
    from app.services.fdi_projets import montant_brut as _brut_montant, entier_brut as _brut_entier
    from app.services.fdi_projets import lire_montant, lire_entier
    for valeur, estime in [(9.6, True), (1650.0, False), (0.17, False), (3070.0, True)]:
        assert lire_montant(_brut_montant(valeur, estime)) == (round(valeur, 2), estime)
    for n, estime in [(18, True), (13000, False), (1, False), (2801, True)]:
        assert lire_entier(_brut_entier(n, estime)) == (n, estime)


def test_une_case_vide_reste_vide_apres_aller_retour():
    """Une ligne sans capex ne doit pas revenir avec un zéro : « non renseigné »
    et « zéro » ne disent pas la même chose et ne se confondent nulle part."""
    from app.services.fdi_projets import montant_brut as _brut_montant, entier_brut as _brut_entier
    from app.services.fdi_projets import lire_montant, lire_entier
    assert lire_montant(_brut_montant(None, None)) == (None, None)
    assert lire_entier(_brut_entier(None, None)) == (None, None)


def test_un_verrou_ne_porte_que_sur_une_colonne_connue():
    """Le nom de colonne part dans la requête sans passer par un paramètre : la
    seule barrière est cette vérification, et elle doit exister."""
    import pytest
    from app.services.fdi_projets import CHAMPS_MODIFIABLES, _garde_si
    assert "fdi_projets.capex_musd" in _garde_si("capex_musd")
    # Le drapeau suit son montant : c'est la colonne porteuse qui décide.
    assert "'capex_musd' = ANY" in _garde_si("capex_estime", "capex_musd")
    assert "fdi_projets.capex_estime" in _garde_si("capex_estime", "capex_musd")
    with pytest.raises(ValueError):
        _garde_si("id")                      # une colonne qui n'est pas factuelle
    with pytest.raises(ValueError):
        _garde_si("x; DROP TABLE fdi_projets")
    assert "description_en" not in CHAMPS_MODIFIABLES  # la description a sa propre route


def test_tout_pays_proposable_est_un_pays_que_l_analyseur_sait_relire():
    """Le formulaire de saisie propose les pays sous leur nom ANGLAIS, et c'est
    ce nom qui repart au serveur pour y être rapproché.

    L'invariant tient tout entier au fait que les deux viennent du MÊME fichier :
    proposer une graphie que la correspondance ignore reviendrait à faire choisir
    à l'utilisateur un pays que l'enregistrement refuserait ensuite. Une première
    version tirait ces noms d'une colonne ref_pays.nom_en qui n'existe pas en
    production — deux autorités sur la graphie de la source valent moins qu'une.
    """
    from app.services.fdi_projets import libelles_pays_en, lire_pays_csv, normaliser
    correspondance = lire_pays_csv()
    noms = libelles_pays_en()
    assert noms, "aucun pays proposable"
    for code, libelle in noms.items():
        assert correspondance.get(normaliser(libelle)) == code, (
            f"« {libelle} » est proposé pour {code} mais l'analyseur ne le rapproche pas")
    # Tout code visé par la correspondance est proposable : sans quoi un pays du
    # relevé n'aurait pas de case dans le formulaire.
    assert set(correspondance.values()) == set(noms)


# ── Arbitrages de troncature : une décision par ligne, versionnée ─────────────

def test_le_fichier_d_arbitrages_est_lisible_et_chaque_ligne_porte_son_motif():
    """Une troncature ambiguë se tranche à la main, et la décision se relit.

    « Pipeline transportati… » recouvre deux postes : Sasol au Mozambique
    transporte du gaz, la CNPC au Niger du pétrole. La décision est donc
    attachée à un rang précis d'une page précise — ce qu'une variante de graphie,
    globale par nature, ne saurait pas exprimer.
    """
    from app.services.fdi_projets import lire_arbitrages, FAMILLES_VARIANTES
    arb = lire_arbitrages()
    for (fichier, ligne, colonne), a in arb.items():
        assert colonne in FAMILLES_VARIANTES, colonne
        assert ligne >= 1
        assert a["brut"], f"{fichier} L{ligne} : libellé brut manquant"
        assert a["motif"], f"{fichier} L{ligne} : motif manquant"


def test_chaque_arbitrage_vise_une_ligne_qui_existe_et_porte_bien_ce_libelle():
    """Le fichier ne peut pas dériver du relevé sans que ce test le dise.

    Un arbitrage pointe sur (page, rang). Si la page disparaît, ou si son rang
    porte désormais autre chose, la décision ne vaut plus pour ce projet — et
    l'appliquer quand même serait la coller sur un projet qui n'est pas le sien.
    L'import lève sur ce cas ; ce test l'attrape avant l'import.
    """
    from app.services.fdi_projets import lire_arbitrages, lire_lot_csv, DOSSIER_PROJETS
    for (fichier, rang, colonne), a in lire_arbitrages().items():
        chemin = DOSSIER_PROJETS / f"{fichier}.csv"
        assert chemin.exists(), f"{fichier} : page absente du relevé"
        ligne = next((l for l in lire_lot_csv(chemin) if l["ligne"] == rang), None)
        assert ligne is not None, f"{fichier} : rang {rang} absent"
        assert (ligne[colonne] or "").strip() == a["brut"], (
            f"{fichier} L{rang} porte « {ligne[colonne]} », l'arbitrage vise « {a['brut']} »")


def test_un_arbitrage_ne_sert_que_si_le_rapprochement_a_echoue():
    """La nomenclature d'abord, la décision humaine seulement en second.

    Si la source cesse un jour de tronquer, le libellé entier se rapproche tout
    seul et l'arbitrage devient inutile — pas faux. C'est l'ordre inverse qui
    serait dangereux : une décision ancienne écraserait alors ce que la source
    dit clairement aujourd'hui.
    """
    from app.services.fdi_projets import lire_arbitrages, lire_lot_csv, DOSSIER_PROJETS
    from app.services.fdi_projets import est_tronque
    for (fichier, rang, colonne), a in lire_arbitrages().items():
        ligne = next(l for l in lire_lot_csv(DOSSIER_PROJETS / f"{fichier}.csv")
                     if l["ligne"] == rang)
        assert est_tronque(ligne[colonne]), (
            f"{fichier} L{rang} : « {ligne[colonne] } » n'est pas tronqué — "
            "il n'y a rien à arbitrer, le rapprochement suffit")


# ── Fusion des graphies d'une même entreprise ─────────────────────────────────

class _BaseAlias:
    """Base simulée : l'entreprise retenue et sa jumelle existent déjà ; chaque
    requête est notée, dans l'ordre."""

    def __init__(self, garde, jumelle):
        self.ids = {normaliser("ACME Corporation"): garde, normaliser("Acme Corp Ltd"): jumelle}
        self.requetes = []

    async def execute(self, requete, params=None):
        sql = " ".join(str(requete).split())
        self.requetes.append(sql)
        ligne = None
        if sql.startswith("SELECT id FROM fdi_entreprises"):
            i = self.ids.get(params["c"])
            ligne = SimpleNamespace(id=i) if i else None
        return SimpleNamespace(first=lambda: ligne)


def test_la_fusion_d_une_jumelle_rapatrie_aussi_les_signaux(monkeypatch):
    """Une entreprise née d'une graphie fautive peut porter des projets ET des
    signaux, et les deux tables la visent sans suppression en cascade : oublier
    les signaux ferait échouer la suppression de la jumelle — et l'import fDi, à
    chaque déploiement, tant que l'alias reste déclaré."""
    import app.services.fdi_projets as S
    monkeypatch.setattr(S, "lire_alias_entreprises",
                        lambda: [("Acme Corp Ltd", "ACME Corporation", "essai")])
    base = _BaseAlias(garde=1, jumelle=2)

    assert asyncio.run(S.appliquer_alias_entreprises(base, "essai")) == 1

    suppression = next(i for i, q in enumerate(base.requetes)
                       if q.startswith("DELETE FROM fdi_entreprises"))
    for table in ("fdi_projets", "fdi_signaux_investisseurs"):
        for colonne in ("entreprise_id", "parent_id"):
            assert f"UPDATE {table} SET {colonne} = :garde WHERE {colonne} = :j" \
                in base.requetes[:suppression], f"{table}.{colonne} n'est pas rapatriée avant la suppression"
