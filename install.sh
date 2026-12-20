#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  if [[ "${1:-}" == "--install-docker" && $EUID == 0 ]] && command -v apt-get >/dev/null; then
    apt-get update
    if apt-cache show docker-compose-v2 >/dev/null 2>&1; then
      apt-get install -y docker.io docker-compose-v2 openssl
    elif apt-cache show docker-compose | grep -E '^Version: (2|5)\.' >/dev/null; then
      apt-get install -y docker.io docker-compose openssl
    else
      echo 'Установите Docker Engine и Compose v2 по инструкции в README.' >&2
      exit 1
    fi
    systemctl enable --now docker
  else
    echo 'Нужны Docker и docker compose. На чистой Ubuntu 24.04 можно запустить sudo ./install.sh --install-docker.' >&2
    exit 1
  fi
fi
docker compose version >/dev/null
docker info >/dev/null
if [[ ! -f .env ]]; then
  if docker volume inspect frame_data >/dev/null 2>&1; then
    echo "Том frame_data уже существует. Восстановите .env из резервной копии, пароль в существующей БД не меняется." >&2
    exit 1
  fi
  domain="${FRAME_DOMAIN:-}"
  if [[ -z "$domain" && -t 0 ]]; then
    read -rp 'Домен для HTTPS (Enter для локального запуска на 127.0.0.1:8080) ' domain
  fi
  if [[ -n "$domain" ]]; then
    [[ "$domain" =~ ^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$ ]] || { echo 'Нужен домен без протокола и пути.' >&2; exit 1; }
    site=$domain; origin=https://$domain; http=0.0.0.0:80; https=0.0.0.0:443
  else
    site=:80; origin=http://127.0.0.1:8080; http=127.0.0.1:8080; https=127.0.0.1:8443
  fi
  admin=$(openssl rand -hex 18)
  token=$(openssl rand -hex 32)
  ( set -C; cat > .env <<CONFIG
FRAME_ORIGIN=$origin
FRAME_SITE=$site
FRAME_HTTP=$http
FRAME_HTTPS=$https
ADMIN_USERNAME=admin
ADMIN_PASSWORD=$admin
ENGINE_TOKEN=$token
CONFIG
  )
fi
chmod 600 .env
if [[ ! -d media ]]; then mkdir -m 755 media; fi
docker compose config --quiet
docker compose up -d --build --wait --wait-timeout 150
echo "Frame запущен. $(grep '^FRAME_ORIGIN=' .env). Для управления откройте /#/admin. Логин и пароль находятся в .env."
