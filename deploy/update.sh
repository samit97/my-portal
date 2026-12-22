#!/usr/bin/env bash
# Install a new version: run from the portal folder after unzipping the new zip over it.
set -euo pipefail
cd "$(dirname "$0")/.."
bash deploy/backup.sh || echo "(backup skipped)"
docker compose up -d --build
docker image prune -f >/dev/null
docker compose ps
