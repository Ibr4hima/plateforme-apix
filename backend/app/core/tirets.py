"""Aucun tiret cadratin (—) ne sort de l'API : il devient demi-cadratin (–).

LA PLATEFORME N'AFFICHE QUE LE DEMI-CADRATIN. Les textes écrits dans le code
du site et de l'application ont été corrigés à la main ; restent ceux qui
viennent d'ailleurs et qu'aucune relecture ne rattrape : les données en base
(définitions du lexique, descriptions, libellés importés), les textes rédigés
par l'IA (traductions des fiches, réponses de l'assistant) et les messages du
serveur. Ce filtre les corrige tous au dernier moment, à la sortie, dans les
réponses JSON et texte — y compris l'assistant, qui répond en flux.

LA BASE N'EST PAS RÉÉCRITE. Les valeurs y restent telles qu'importées : un
libellé source peut porter un tiret cadratin et servir de clé à l'import
(« NON VENTILE — Océanie » des tableaux NACE) ; le réécrire dans la base
casserait le rapprochement au prochain import. Seule leur présentation change.

LE CORPS GARDE SA LONGUEUR. En UTF-8, les deux tirets font trois octets
(E2 80 94 et E2 80 93), et leur forme échappée en JSON six caractères
(\\u2014, \\u2013) : le remplacement se fait octet pour octet, sans recalculer
Content-Length ni retenir la réponse — un flux reste un flux. Les fichiers
(classeurs, PDF, images) ne sont pas touchés : seuls les corps JSON et texte
le sont.
"""

CADRATIN, DEMI_CADRATIN = "—".encode(), "–".encode()
CADRATIN_ECHAPPE, DEMI_CADRATIN_ECHAPPE = b"\\u2014", b"\\u2013"


def sans_cadratin(corps: bytes) -> bytes:
    """Le corps d'une réponse, ses tirets cadratins devenus demi-cadratins."""
    if b"\xe2\x80\x94" not in corps and b"\\u2014" not in corps:
        return corps
    return corps.replace(CADRATIN, DEMI_CADRATIN).replace(CADRATIN_ECHAPPE, DEMI_CADRATIN_ECHAPPE)


class DemiCadratinMiddleware:
    """Middleware ASGI : réécrit les corps JSON et texte de toutes les réponses."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        texte = False

        async def envoyer(message):
            nonlocal texte
            if message["type"] == "http.response.start":
                type_contenu = b""
                for nom, valeur in message.get("headers") or []:
                    if nom.lower() == b"content-type":
                        type_contenu = valeur.lower()
                        break
                texte = type_contenu.startswith((b"application/json", b"text/"))
            elif message["type"] == "http.response.body" and texte:
                corps = message.get("body", b"")
                if corps:
                    message = {**message, "body": sans_cadratin(corps)}
            await send(message)

        await self.app(scope, receive, envoyer)
