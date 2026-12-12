#!/usr/bin/env bash
# Déploiement de la démo APIX sur le VPS.
#  1. construit les nouvelles images (si le build échoue, l'ancienne version
#     reste en ligne → pas de page cassée pour les testeurs) ;
#  2. applique les migrations SQL non encore appliquées ;
#  3. (re)démarre la stack et nettoie les images orphelines.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env.prod ]; then
  echo "✗ .env.prod introuvable. Copier .env.prod.example → .env.prod et le renseigner." >&2
  exit 1
fi
if [ ! -f secrets.caddy.env ]; then
  echo "✗ secrets.caddy.env introuvable. Copier secrets.caddy.env.example et générer le hash basic-auth." >&2
  exit 1
fi

# ── Les réglages de l'IA, venus des secrets GitHub ──────────────────────────
# La clé API (assistant, noms proposés, lecture des captures fDi) n'est écrite
# dans AUCUN fichier versionné. Elle est un secret du dépôt GitHub
# (ANTHROPIC_API_KEY), le modèle une variable (ASSISTANT_MODELE,
# FDI_LECTURE_MODELE) ; le déploiement les transmet (.github/workflows/
# deploy-demo.yml) et on les pose ici dans backend/.env, que git ignore et que
# l'image du backend embarque à la construction. Changer la clé, c'est changer
# le secret et redéployer. Un réglage absent laisse backend/.env tel quel.
poser_reglage() {
  local nom="$1" valeur="$2"
  [ -n "$valeur" ] || return 0
  touch backend/.env
  grep -v "^${nom}=" backend/.env > backend/.env.nouveau || true
  printf '%s=%s\n' "$nom" "$valeur" >> backend/.env.nouveau
  mv backend/.env.nouveau backend/.env
  chmod 600 backend/.env
  echo "  ✓ ${nom} posé dans backend/.env"
}
echo "▸ Réglages de l'IA…"
poser_reglage ANTHROPIC_API_KEY "${ANTHROPIC_API_KEY:-}"
poser_reglage ASSISTANT_MODELE "${ASSISTANT_MODELE:-}"
poser_reglage FDI_LECTURE_MODELE "${FDI_LECTURE_MODELE:-}"

set -a; source .env.prod; set +a
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod"

# Le réseau partagé avec les autres services du VPS, que Caddy rejoint (voir docker-compose.prod.yml)
docker network inspect apix_proxy >/dev/null 2>&1 || docker network create apix_proxy >/dev/null

echo "▸ Build des images (l'ancienne version reste en ligne si le build échoue)…"
$COMPOSE build

echo "▸ Démarrage de la base de données…"
$COMPOSE up -d postgres
echo "  attente de Postgres…"
for _ in $(seq 1 30); do
  if $COMPOSE exec -T postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; then break; fi
  sleep 2
done

echo "▸ Migrations…"
bash scripts/apply_migrations.sh

# Les PDF des potentialités et des avantages étaient écrits dans /tmp du
# conteneur backend, effacé à chaque remplacement du conteneur. Le code les
# range désormais dans le volume persistant /app/uploads ; avant de remplacer
# l'ancien conteneur, on y recopie ceux qu'il garde encore en /tmp (sans rien
# écraser). Sans effet une fois l'ancien code parti : /tmp ne reçoit plus rien.
echo "▸ Reprise des PDF des opportunités laissés dans /tmp…"
if [ -n "$($COMPOSE ps -q backend 2>/dev/null)" ]; then
  $COMPOSE exec -T backend sh -c '
    set -e
    for d in avantages_fichiers potentialites_fichiers; do
      [ -d "/tmp/$d" ] || continue
      mkdir -p "/app/uploads/$d"
      n=0
      for f in "/tmp/$d"/*; do
        [ -f "$f" ] || continue
        [ -e "/app/uploads/$d/${f##*/}" ] || { cp -p "$f" "/app/uploads/$d/"; n=$((n+1)); }
      done
      echo "  ✓ /tmp/$d : $n fichier(s) repris"
    done' || echo "  ⚠ reprise impossible (conteneur backend absent ?) — rien n'est perdu de plus qu'avant."
fi

echo "▸ (Re)démarrage de la stack…"
$COMPOSE up -d

# Le Caddyfile est monté en bind-mount : `up -d` ne recrée pas le conteneur
# quand seul son CONTENU change, donc Caddy garde son ancienne config en
# mémoire. On recharge explicitement (reload à chaud, sinon redémarrage) pour
# que toute modif de routage prenne effet à chaque déploiement.
echo "▸ Rechargement de la configuration Caddy…"
# `caddy reload` doit connaître l'adaptateur Caddyfile, sinon il tente de lire
# le fichier comme du JSON et échoue. On recharge à chaud ; en cas d'échec, on
# force un redémarrage complet du conteneur (qui relit le Caddyfile monté).
if $COMPOSE exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; then
  echo "  ✓ Caddy rechargé à chaud."
else
  echo "  ⚠ reload impossible — redémarrage du conteneur Caddy…"
  $COMPOSE restart caddy
fi

# Le volume backend_uploads est monté sur /app/uploads mais créé « root » par
# Docker, alors que le backend tourne en utilisateur non-root (uid 1000) → sans
# ce chown, les téléversements (PDF du code, modalités, projets…) échouent.
# On attend que le conteneur backend soit lancé, on chowne, puis on affiche un
# diagnostic (droits + test d'écriture) directement dans les logs de déploiement.
echo "▸ Droits + diagnostic du dossier uploads…"
for _ in $(seq 1 15); do
  if [ -n "$($COMPOSE ps -q backend 2>/dev/null)" ]; then break; fi
  sleep 2
done
$COMPOSE exec -T -u root backend sh -c '
  set -e
  mkdir -p /app/uploads/code_investissement /app/uploads/modalites_application
  chown -R 1000:1000 /app/uploads
  echo "  --- ls -la /app/uploads ---"; ls -la /app/uploads
  echo "  --- modalites ---"; ls -la /app/uploads/modalites_application 2>&1 || true
  echo "  --- test écriture appuser ---"
  su appuser -s /bin/sh -c "touch /app/uploads/modalites_application/_wt && echo WRITE_OK && rm -f /app/uploads/modalites_application/_wt" 2>&1 || echo WRITE_FAIL
' || echo "  ⚠ exec backend impossible (conteneur pas prêt ?)"

# Les CSV NACE vérifiés sont versionnés dans le dépôt et embarqués dans l'image
# backend : on rejoue l'import à chaque déploiement pour que la base suive les
# fichiers. L'opération est un upsert idempotent, donc sans effet de bord.
# Un échec n'interrompt pas le déploiement : le site reste en ligne avec les
# données précédentes, et le message ci-dessous le signale dans les logs.
echo "▸ Import des données NACE (commerce extérieur)…"
$COMPOSE exec -T backend python scripts/nace/importer.py \
  || echo "  ⚠ import NACE en échec — les données du commerce extérieur n'ont pas été mises à jour."

# Même principe pour la nomenclature fDi Markets : les CSV sont versionnés et
# embarqués dans l'image, l'import est un upsert idempotent. La base suit donc
# le dépôt à chaque déploiement, sans intervention manuelle.
echo "▸ Import de la classification fDi Markets…"
$COMPOSE exec -T backend python scripts/fdi/importer.py \
  || echo "  ⚠ import fDi en échec — la nomenclature sectorielle n'a pas été mise à jour."

# Les pages de projets relevées à la main, ensuite : elles s'appuient sur la
# nomenclature qui vient d'être importée pour rattacher secteurs et types. Les
# descriptions saisies en administration et les entreprises arbitrées survivent
# au rejeu — c'est l'empreinte de chaque ligne qui les protège.
echo "▸ Import des projets fDi Markets…"
$COMPOSE exec -T backend python scripts/fdi/importer_projets.py \
  || echo "  ⚠ import des projets fDi en échec — la table des projets n'a pas été mise à jour."

# Les signaux d'investisseur. Ce que l'administration y ajoute à la main — les
# destinations, secteurs, activités et natures que le tableau de fDi cachait —
# porte l'origine « saisie » et n'est pas réécrit par ce rejeu.
echo "▸ Import des signaux fDi Markets…"
$COMPOSE exec -T backend python scripts/fdi/importer_signaux.py \
  || echo "  ⚠ import des signaux fDi en échec — la table des signaux n'a pas été mise à jour."

echo "▸ Nettoyage des images inutilisées…"
docker image prune -f >/dev/null 2>&1 || true

echo "✅ Déploiement terminé."
