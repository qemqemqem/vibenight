#!/usr/bin/env bash
# One-time setup of a dedicated vibenight server. Fresh Ubuntu 24.04, run as root:
#
#   scp deploy/setup.sh root@<ip>:/root/ && ssh root@<ip> bash /root/setup.sh
#
# Optional arguments: <main-hostname> <pieces-hostname>
#   (default vibenight.limitcycle.ai vibenight-pieces.limitcycle.ai)
# Environment: REPO (git URL), CLOUDFLARE_ONLY=0 to accept web traffic from anywhere.
#
# What it does: installs Node 22 (official tarball, checksum-verified) and Caddy,
# clones the public repo to /opt/vibenight (owned by root, read-only to the
# service), runs the server as an unprivileged 'vibenight' user under a
# hardened systemd unit, puts Caddy (HTTPS) in front, firewalls 80/443 to
# Cloudflare's ranges, disables SSH passwords, and turns on security updates.
set -euo pipefail

MAIN=${1:-vibenight.limitcycle.ai}
PIECES=${2:-vibenight-pieces.limitcycle.ai}
REPO=${REPO:-https://github.com/qemqemqem/vibenight.git}
CLOUDFLARE_ONLY=${CLOUDFLARE_ONLY:-1}
APP=/opt/vibenight

[ "$(id -u)" = 0 ] || { echo "run as root"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "==> packages"
apt-get update -q
apt-get upgrade -yq
apt-get install -yq git gh curl xz-utils ca-certificates gnupg ufw unattended-upgrades debian-keyring debian-archive-keyring apt-transport-https

echo "==> Node 22 (nodejs.org tarball, sha256-checked)"
case "$(uname -m)" in x86_64) ARCH=x64 ;; aarch64) ARCH=arm64 ;; *) echo "unsupported arch"; exit 1 ;; esac
BASE=https://nodejs.org/dist/latest-v22.x
TARBALL=$(curl -fsSL "$BASE/SHASUMS256.txt" | grep -oE "node-v22\.[0-9]+\.[0-9]+-linux-$ARCH\.tar\.xz" | head -1)
cd /tmp
curl -fsSLO "$BASE/$TARBALL"
curl -fsSL "$BASE/SHASUMS256.txt" | grep " $TARBALL\$" | sha256sum -c -
tar -xJf "$TARBALL" -C /usr/local --strip-components=1 --exclude CHANGELOG.md --exclude LICENSE --exclude README.md
rm -f "$TARBALL"
node --version

echo "==> Caddy (official apt repo)"
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -yq caddy
fi

echo "==> app user and code"
id vibenight >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin vibenight
if [ ! -d "$APP/.git" ]; then git clone --quiet "$REPO" "$APP"; fi
cd "$APP"
git pull --quiet --ff-only
npm ci --omit=dev --no-audit --no-fund
mkdir -p "$APP/.data"
chown -R vibenight:vibenight "$APP/.data"
chmod 700 "$APP/.data"

echo "==> systemd service"
sed -e "s#__MAIN__#$MAIN#g" -e "s#__PIECES__#$PIECES#g" -e "s#__REPO__#$REPO#g" deploy/vibenight.service > /etc/systemd/system/vibenight.service
systemctl daemon-reload
systemctl enable --now vibenight
systemctl restart vibenight

echo "==> Caddy (HTTPS in front)"
sed -e "s#__MAIN__#$MAIN#g" -e "s#__PIECES__#$PIECES#g" deploy/Caddyfile > /etc/caddy/Caddyfile
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

echo "==> firewall"
ufw --force reset >/dev/null
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
if [ "$CLOUDFLARE_ONLY" = 1 ]; then
  for net in $(curl -fsSL https://www.cloudflare.com/ips-v4) $(curl -fsSL https://www.cloudflare.com/ips-v6); do
    ufw allow proto tcp from "$net" to any port 80,443 >/dev/null
  done
  echo "   80/443 open to Cloudflare only (re-run this script if Cloudflare's ranges change)"
else
  ufw allow 80,443/tcp
fi
ufw --force enable

echo "==> SSH: keys only"
cat > /etc/ssh/sshd_config.d/10-vibenight.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
systemctl reload ssh || systemctl reload sshd || true

echo "==> automatic security updates"
dpkg-reconfigure -f noninteractive unattended-upgrades

sleep 2
KEY=$(cat "$APP/.data/admin-key" 2>/dev/null || echo '(starting: see journalctl -u vibenight)')
cat <<EOF

✅ vibenight is set up.
   Phones:     https://$MAIN/
   Watch:      https://$MAIN/host              (anyone: the show, no host controls)
   Projector:  https://$MAIN/host?key=$KEY     (with host controls)
   Admin:      https://$MAIN/?key=$KEY         (a phone with host controls)
   Logs:       journalctl -u vibenight -f
   Update:     bash $APP/deploy/update.sh
EOF
