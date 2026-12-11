#!/usr/bin/env bash
# Applique les migrations SQL non encore appliquées, en suivant l'état dans la
# table « schema_migrations ». Idempotent : ne rejoue jamais une migration déjà
# passée (y compris celles exécutées par initdb au tout premier démarrage).
set -euo pipefail

cd "$(dirname "$0")/.."

# Variables POSTGRES_* (depuis .env.prod)
set -a; source .env.prod; set +a

COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env.prod"
psql_c() { $COMPOSE exec -T postgres psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"; }

# Table de suivi
psql_c -c "CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz DEFAULT now());" >/dev/null

count=$(psql_c -tAc "SELECT count(*) FROM schema_migrations;")
initialized=$(psql_c -tAc "SELECT to_regclass('public.ref_pays') IS NOT NULL;")

# Baseline : base déjà initialisée par initdb mais suivi vide → on marque toutes
# les migrations existantes comme appliquées, sans les rejouer.
if [ "$count" = "0" ] && [ "$initialized" = "t" ]; then
  echo "  Baseline : marquage des migrations existantes comme appliquées (sans rejouer)."
  for f in database/migrations/*.sql; do
    name=$(basename "$f")
    psql_c -c "INSERT INTO schema_migrations(filename) VALUES ('$name') ON CONFLICT DO NOTHING;" >/dev/null
  done
  echo "  Baseline posée."
  exit 0
fi

# Migrations manquantes, dans l'ordre
en_attente=()
for f in $(ls database/migrations/*.sql | sort); do
  name=$(basename "$f")
  already=$(psql_c -tAc "SELECT 1 FROM schema_migrations WHERE filename='$name';")
  [ "$already" = "1" ] || en_attente+=("$f")
done

if [ "${#en_attente[@]}" -eq 0 ]; then
  echo "  Aucune nouvelle migration."
  exit 0
fi

# ── Sauvegarde complète AVANT la première migration ─────────────────────────
# Une migration peut supprimer ou transformer des données : on ne la joue
# jamais sans une copie intégrale de la base, prise à l'instant d'avant. La
# copie est HORS du dépôt (un « git reset --hard » ne l'atteint pas), lisible
# par le seul compte de déploiement, et vérifiée : si elle est vide ou
# illisible, le déploiement s'arrête ici, base intacte. On garde les dix
# dernières.
#
# Restaurer (sur le serveur, dans le dossier du dépôt) :
#   C="docker compose -f docker-compose.prod.yml --env-file .env.prod"
#   $C exec -T postgres pg_restore --clean --if-exists --no-owner \
#     -U "$POSTGRES_USER" -d "$POSTGRES_DB" < ~/apix_sauvegardes/<fichier>.dump
SAUVEGARDES="${APIX_SAUVEGARDES:-$HOME/apix_sauvegardes}"
umask_avant=$(umask)
umask 077
mkdir -p "$SAUVEGARDES"
chmod 700 "$SAUVEGARDES"
copie="$SAUVEGARDES/avant_migration_$(date +%Y%m%d_%H%M%S).dump"
echo "  Sauvegarde de la base avant ${#en_attente[@]} migration(s)…"
if ! $COMPOSE exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "$copie" \
   || [ ! -s "$copie" ] \
   || ! $COMPOSE exec -T postgres pg_restore --list < "$copie" > /dev/null; then
  rm -f "$copie"
  echo "✗ Sauvegarde impossible ou illisible : aucune migration n'est appliquée, la base est intacte." >&2
  exit 1
fi
umask "$umask_avant"
echo "  ✓ Sauvegarde : $copie ($(du -h "$copie" | cut -f1))"
ls -1t "$SAUVEGARDES"/avant_migration_*.dump | tail -n +11 | xargs -r rm -f

# Application, dans l'ordre
for f in "${en_attente[@]}"; do
  name=$(basename "$f")
  echo "  → application de $name"
  $COMPOSE exec -T postgres psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$f"
  psql_c -c "INSERT INTO schema_migrations(filename) VALUES ('$name');" >/dev/null
done

echo "  Migrations appliquées."
