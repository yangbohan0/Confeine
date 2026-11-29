#!/usr/bin/env bash
# Weekly: rebuild data/conferences.json from open data and the curated files,
# and look for promotional images of new conferences. The running site picks
# up the new file by itself (no restart needed); editions changed by the
# tracker or in the data center are never overwritten.
set -euo pipefail
cd /opt/confeine
python3 scripts/build_data.py
python3 scripts/fetch_images.py || true
python3 scripts/build_data.py
echo "$(date -u) data refreshed"
