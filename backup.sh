#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
mkdir -p backups
file="frame-$(date -u +%Y%m%dT%H%M%SZ)-$$.sqlite"
docker compose exec -T app node server/backup.mjs "/data/$file"
docker compose cp "app:/data/$file" "backups/$file"
chmod 600 "backups/$file"
docker compose exec -T app node -e 'require("node:fs").unlinkSync(process.argv[1])' "/data/$file"
echo "Сохранено backups/$file. Храните .env и media/ отдельно вместе с резервной копией."
