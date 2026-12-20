#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 2 || $2 != --replace || ! -f "$1" ]]; then
  echo 'Укажите проверенную копию. Пример ./restore.sh backups/файл.sqlite --replace' >&2
  exit 1
fi
source_file=$(realpath "$1")
cd "$(dirname "$0")"
docker compose stop app
# Keep the service stopped on failure, so an operator can examine the volume.
docker compose run --rm -T --no-deps app node server/restore.mjs - --offline < "$source_file"
docker compose up -d --wait
