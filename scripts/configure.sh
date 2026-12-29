#!/bin/sh
# Docker-only bootstrap. No account, model download or infrastructure access.
set -eu
if [ -e .env ]; then
  printf '%s\n' '.env exists; keeping it. Edit it or use the web settings.'
  exit 0
fi
umask 077
tmp=$(mktemp .core-env.XXXXXX)
trap 'rm -f "$tmp"' EXIT HUP INT TERM
docker run --rm --network none node:24-bookworm-slim node -e 'console.log("CORE_OWNER_TOKEN=" + require("node:crypto").randomBytes(32).toString("base64url"))' > "$tmp"
test -s "$tmp"
# A hard link makes creation exclusive: an existing configuration is never replaced.
ln "$tmp" .env
printf '%s\n' 'Created .env. Copy CORE_OWNER_TOKEN into the local web sign-in screen. Keep this file private.'
