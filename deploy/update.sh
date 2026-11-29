#!/usr/bin/env bash
# Deploy the latest code from GitHub and restart. Data in /var/lib/confeine is untouched.
#   sudo bash /opt/confeine/deploy/update.sh
set -euo pipefail
BRANCH="${BRANCH:-main}"
cd /opt/confeine
sudo -u confeine git fetch -q origin "$BRANCH"
OLD=$(git rev-parse --short HEAD)
# data/conferences.json is rebuilt on the server every week; take the repository's copy, the weekly job will refresh it.
sudo -u confeine git reset -q --hard "origin/$BRANCH"
NEW=$(git rev-parse --short HEAD)
install -m 755 deploy/backup.sh /usr/local/bin/confeine-backup
install -m 755 deploy/refresh-data.sh /usr/local/bin/confeine-refresh-data
systemctl restart confeine
sleep 2
curl -fsS -o /dev/null http://127.0.0.1:3000/api/config && echo "Updated $OLD → $NEW, running." || { journalctl -u confeine -n 30 --no-pager; exit 1; }
