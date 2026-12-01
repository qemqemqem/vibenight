#!/usr/bin/env bash
# Update the engine on the server (run as root). The library updates itself:
# the service pulls main every 15 s into .data/library-repo. Engine code only
# changes when you run this.
set -euo pipefail
cd /opt/vibenight
git pull --ff-only
npm ci --omit=dev --no-audit --no-fund
systemctl restart vibenight
sleep 2
systemctl --no-pager --lines=5 status vibenight
