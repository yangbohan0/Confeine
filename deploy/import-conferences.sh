#!/usr/bin/env bash
# Import conferences from open sources into the data center's review queue.
# Nothing is published until an admin approves it (Data center > Review).
#   sudo bash /opt/confeine/deploy/import-conferences.sh --dry-run   # show what would be added
#   sudo bash /opt/confeine/deploy/import-conferences.sh             # inspire + series + data/import/editions-*.json
#   sudo bash /opt/confeine/deploy/import-conferences.sh --source inspire
set -euo pipefail
cd /opt/confeine
DATA_DIR=$(grep -E '^DATA_DIR=' /etc/confeine.env 2>/dev/null | cut -d= -f2- || true)
DATA_DIR="${DATA_DIR:-/var/lib/confeine}"
sudo -u confeine node --no-warnings server/importer/cli.js --data-dir "$DATA_DIR" "$@"
