#!/usr/bin/env bash
# Update the supervisor and deploy scripts on the server (run as root). Everything
# else updates itself: the service runs main from .data/live and pulls every 15 s.
set -euo pipefail
cd /opt/vibenight
git pull --ff-only
npm ci --omit=dev --no-audit --no-fund
systemctl restart vibenight
sleep 2
systemctl --no-pager --lines=5 status vibenight
