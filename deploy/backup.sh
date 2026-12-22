#!/usr/bin/env bash
# Nightly backup: safe database copy inside the container, then a copy on the server disk (~/portal-backups).
# Installed by the guide as a cron job:  30 2 * * *  ~/my-portal/deploy/backup.sh >> ~/portal-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p ~/portal-backups
docker compose exec -T portal node src/backup.js
docker compose cp portal:/data/backups/. ~/portal-backups/
find ~/portal-backups -name 'portal-*.db' -mtime +"${BACKUP_KEEP_DAYS:-14}" -delete
echo "$(date '+%F %T') backup ok: $(ls -1 ~/portal-backups | wc -l) files"
