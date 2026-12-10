#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
host=${1:-}
if ! printf '%s\n' "$host" | LC_ALL=C grep -Eq '^([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$'; then
  echo 'Usage: sh deploy/init-env.sh your.public.hostname' >&2
  exit 1
fi
if [ -e .env.production ]; then
  echo 'Existing .env.production kept. Edit it to change the public hostname or OAuth settings.'
  exit 0
fi
umask 077
set -C
postgres_password=$(openssl rand -hex 32)
redis_password=$(openssl rand -hex 32)
session_secret=$(openssl rand -hex 40)
encryption_key=$(openssl rand -hex 32)
cat > .env.production <<ENV
PUBLIC_HOST=$host
POSTGRES_PASSWORD=$postgres_password
REDIS_PASSWORD=$redis_password
SESSION_SECRET=$session_secret
ENCRYPTION_KEY=$encryption_key
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
SLACK_CLIENT_ID=
SLACK_CLIENT_SECRET=
QUEUE_ADMIN_EMAILS=
ENV
echo 'Created .env.production. Add the OAuth credentials on the server and retain this file between deploys.'
