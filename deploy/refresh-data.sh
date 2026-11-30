#!/usr/bin/env bash
# Weekly: rebuild data/conferences.json from open data and the curated files,
# and look for promotional images of new conferences (official share images,
# then photos of the host city). The running site picks
# up the new file by itself (no restart needed); editions changed by the
# tracker or in the data center are never overwritten.
set -euo pipefail
cd /opt/confeine
python3 scripts/build_data.py
python3 scripts/fetch_images.py || true
python3 scripts/build_data.py
# Host-city photos for conferences without an official image (the site picks them up by itself).
DATA_DIR="${DATA_DIR:-/var/lib/confeine}" node --no-warnings scripts/fetch_city_images.js || true
# New physics conferences from INSPIRE-HEP (CC0) wait in the data center's review queue.
DATA_DIR="${DATA_DIR:-/var/lib/confeine}" node --no-warnings server/importer/cli.js --source inspire || true
echo "$(date -u) data refreshed"
