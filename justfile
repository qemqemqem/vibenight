# vibenight's everyday commands. Run `just` to list them (https://just.systems).
# They wrap the npm scripts; DATA_DIR, PORT and PIECES_PORT work as they do there.

data := env("DATA_DIR", justfile_directory() / ".data")
port := env("PORT", "7070")
pieces_port := env("PIECES_PORT", "7071")
pidfile := data / "party.pid"
logfile := data / "party.log"

# List the commands
[private]
default:
    @just --list --unsorted

# ---- the server ------------------------------------------------------------------

# Start the server in the background. It runs the latest origin/main and pulls every 15 s, so merged PRs go live on their own
up:
    #!/usr/bin/env bash
    set -euo pipefail
    mkdir -p "{{data}}"
    if [ -f "{{pidfile}}" ] && kill -0 "$(cat "{{pidfile}}")" 2>/dev/null; then
      echo "Already up (pid $(cat "{{pidfile}}"))."; just urls; exit 0
    fi
    if fuser "{{port}}/tcp" > /dev/null 2>&1; then
      echo "Something else is already on port {{port}}. 'just down' stops it."; exit 1
    fi
    # while Tailscale Funnel serves our ports (just funnel), hand out its public links
    [ -n "${PUBLIC_URL:-}" ] || eval "$(just _funnel-env)"
    setsid nohup node engine/server/supervise.js --pull 15 > "{{logfile}}" 2>&1 < /dev/null &
    echo $! > "{{pidfile}}"
    for _ in $(seq 120); do
      if curl -sf "http://localhost:{{port}}/api/state" > /dev/null; then just urls; exit 0; fi
      kill -0 "$(cat "{{pidfile}}")" 2>/dev/null || { echo "The server failed to start:"; tail -20 "{{logfile}}"; rm -f "{{pidfile}}"; exit 1; }
      sleep 0.5
    done
    echo "Still starting (pid $(cat "{{pidfile}}")). 'just logs' shows its progress."

# Stop the server, including one started some other way (npm run party, npm start, npm run dev)
down:
    #!/usr/bin/env bash
    set -uo pipefail
    held() { fuser "{{port}}/tcp" "{{pieces_port}}/tcp" 2>/dev/null | xargs -n1 2>/dev/null | sort -u; }
    pids=""
    [ -f "{{pidfile}}" ] && pids=$(cat "{{pidfile}}")
    # whatever holds our ports, plus its supervisor (which would otherwise restart it)
    for pid in $(held); do
      parent=$(ps -o ppid= -p "$pid" | tr -d ' ')
      ps -o args= -p "$parent" 2>/dev/null | grep -q 'supervise\.js' && pids="$pids $parent"
      pids="$pids $pid"
    done
    alive=$(for pid in $pids; do kill -0 "$pid" 2>/dev/null && echo "$pid"; done | sort -u)
    rm -f "{{pidfile}}"
    if [ -z "$alive" ]; then echo "Not running."; exit 0; fi
    kill $alive 2>/dev/null
    for _ in $(seq 40); do
      [ -z "$(held)" ] && ! kill -0 $alive 2>/dev/null && { echo "Stopped."; exit 0; }
      sleep 0.25
    done
    echo "Still running after 10 s; forcing it."; kill -9 $alive $(held) 2>/dev/null; echo "Stopped."

# Stop the server and start it again
restart: down up

# Is it up, what's playing, and which commit of main it runs
status:
    #!/usr/bin/env bash
    set -uo pipefail
    if ! state=$(curl -sf "http://localhost:{{port}}/api/state"); then echo "Down."; exit 0; fi
    pid=$( [ -f "{{pidfile}}" ] && cat "{{pidfile}}" || echo "?")
    echo "Up on port {{port}} (pid $pid)."
    eval "$(just _funnel-env)"; [ -n "${PUBLIC_URL:-}" ] && echo "On the internet via Tailscale Funnel: $PUBLIC_URL (just funnel-off ends it)"
    [ -d "{{data}}/live/.git" ] && echo "Main at $(git -C "{{data}}/live" log -1 --format='%h %s (%cr)')"
    echo "$state" | node -e '
      const s = JSON.parse(require("fs").readFileSync(0, "utf8"));
      const p = s.play;
      console.log(p ? `Playing: ${p.title} (${p.slug}) · ${s.phase} · ${p.players.length} players` : `Nothing playing (${s.phase})`);
      console.log(`Phones: ${s.phones}${s.pinned ? ` · 📌 pinned to ${s.pinned}` : ""}${s.paused ? " · ⏸ paused" : ""}`);'

# Follow the server's log
logs:
    tail -n 40 -f "{{logfile}}"

# Print the projector, phone and admin links
urls:
    @awk '/vibenight is up/ { buf = ""; on = 1 } /^ *pid [0-9]/ { on = 0 } on { buf = buf $0 "\n" } END { printf "%s", buf }' "{{logfile}}" 2>/dev/null | grep . || echo "No links yet: start the server with 'just up'."

# Open the projector page in a browser
projector:
    xdg-open "http://localhost:{{port}}/host?key=${ADMIN_KEY:-$(cat "{{data}}/admin-key")}"

# Put the server on the internet with Tailscale Funnel, for friends who aren't on your wifi, and print the links to share
funnel:
    #!/usr/bin/env bash
    set -euo pipefail
    command -v tailscale > /dev/null || { echo "Tailscale isn't installed (https://tailscale.com/download)."; exit 1; }
    ts() { tailscale "$@" > /dev/null 2>&1 || sudo tailscale "$@" > /dev/null; }   # sudo unless you're Tailscale's operator
    if [ -z "$(just _funnel-env)" ]; then
      echo "Turning on Tailscale Funnel (port 443 → {{port}}, 8443 → {{pieces_port}})…"
      ts funnel --bg --https=443 "http://localhost:{{port}}"
      ts funnel --bg --https=8443 "http://localhost:{{pieces_port}}"
    fi
    eval "$(just _funnel-env)"
    [ -n "${PUBLIC_URL:-}" ] || { echo "Funnel didn't come up; 'tailscale funnel status' shows what's served."; exit 1; }
    # restart unless the server already hands out the public links
    if ! curl -sf "http://localhost:{{port}}/api/state" > /dev/null || ! grep -qF "$PUBLIC_URL" "{{logfile}}" 2>/dev/null; then
      just down > /dev/null
      out=$(just up) || { echo "$out"; exit 1; }
    fi
    key=${ADMIN_KEY:-$(cat "{{data}}/admin-key")}
    b=$(tput bold 2>/dev/null || true); n=$(tput sgr0 2>/dev/null || true)
    echo
    echo "  vibenight is on the internet (Tailscale Funnel)"
    echo
    echo "  ${b}Main page${n} (projector):  ${b}${PUBLIC_URL}host?key=$key${n}"
    echo "  ${b}Phone page${n}:             ${b}${PUBLIC_URL}${n}"
    echo
    echo "  The main page link carries the admin key (skip, pin, settings): share it only with people you trust."
    echo "  Turn it off with: just funnel-off"
    echo

# Take the server off the internet: turn off the funnel and go back to local links
funnel-off:
    #!/usr/bin/env bash
    set -euo pipefail
    ts() { tailscale "$@" > /dev/null 2>&1 || sudo tailscale "$@" > /dev/null; }
    if [ -n "$(just _funnel-env)" ]; then
      ts funnel --https=443 off
      ts funnel --https=8443 off
    fi
    echo "Funnel is off."
    if curl -sf "http://localhost:{{port}}/api/state" > /dev/null; then just restart > /dev/null && echo "Server restarted with local links:" && just urls; fi

# PUBLIC_URL / PIECES_ORIGIN exports while Tailscale Funnel serves our ports; nothing otherwise
_funnel-env:
    #!/usr/bin/env bash
    command -v tailscale > /dev/null || exit 0
    host=$(tailscale status --json 2>/dev/null | node -pe 'JSON.parse(require("fs").readFileSync(0, "utf8")).Self.DNSName.replace(/\.$/, "")' 2>/dev/null) || exit 0
    tailscale serve status --json 2>/dev/null | node -e '
      const [host, port, piecesPort] = process.argv.slice(1);
      let s = {}; try { s = JSON.parse(require("fs").readFileSync(0, "utf8")); } catch {}
      const on = (ext, local) => s.AllowFunnel?.[`${host}:${ext}`] && s.Web?.[`${host}:${ext}`]?.Handlers?.["/"]?.Proxy === `http://localhost:${local}`;
      if (on(443, port) && on(8443, piecesPort)) console.log(`export PUBLIC_URL=https://${host}/ PIECES_ORIGIN=https://${host}:8443`);
    ' "$host" "{{port}}" "{{pieces_port}}"

# Serve this checkout's own library and engine in the foreground (never pulls): for testing local engine changes
start:
    npm start

# ---- pieces ------------------------------------------------------------------------

# Make a new piece from the starter (flags: --watch for a visual, --custom for your own phone page)
new slug *flags:
    npm run new -- {{slug}} {{flags}}

# Loop one piece in the dev server (e.g. just dev my-piece --bots 6)
dev slug *flags:
    npm run dev -- {{slug}} {{flags}}

# Run the checks CI runs on a piece
check slug:
    npm run check -- {{slug}}

# A real session with headless phones and screenshots (e.g. just try my-piece --phones 2 --bots 4 --shots 5,10)
try slug *flags:
    npm run try -- {{slug}} {{flags}}

# ---- the repo ----------------------------------------------------------------------

# Engine unit tests
test:
    npm test

# Install dependencies and the browser the checks use
setup:
    npm install
    npx playwright install chromium

# Open pull requests
prs:
    gh pr list
