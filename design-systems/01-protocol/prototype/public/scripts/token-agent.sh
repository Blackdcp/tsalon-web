#!/bin/bash
# T Salon Token Agent bootstrap for macOS/Linux.
# Installs login/startup and daily schedulers, then runs one upload immediately.

set -u

TOKEN=""
HOST="https://www.tsalon.tech"
INSTALL=0
UNINSTALL=0
SCHEDULED_RUN=0
DRY_RUN=0
REGISTER_ONLY=0

for arg in "$@"; do
  case "$arg" in
    --token=*) TOKEN="${arg#*=}" ;;
    --host=*) HOST="${arg#*=}" ;;
    --install) INSTALL=1 ;;
    --uninstall) UNINSTALL=1 ;;
    --scheduled-run) SCHEDULED_RUN=1 ;;
    --dry-run|--local) DRY_RUN=1 ;;
    --register-only) REGISTER_ONLY=1 ;;
  esac
done

TSALON_DIR="$HOME/.tsalon"
OS_NAME="$(uname -s 2>/dev/null || true)"

if [ "$UNINSTALL" -eq 1 ]; then
  label="tech.tsalon.token-agent"
  plist="$HOME/Library/LaunchAgents/$label.plist"
  if [ "$OS_NAME" = "Darwin" ]; then
    uid="$(id -u)"
    launchctl bootout "gui/$uid" "$plist" >/dev/null 2>&1 || launchctl unload "$plist" >/dev/null 2>&1 || true
    rm -f "$plist" 2>/dev/null || true
  fi
  if command -v crontab >/dev/null 2>&1; then
    old="$(crontab -l 2>/dev/null || true)"
    filtered="$(printf '%s\n' "$old" | grep -v 'tsalon.tech/scripts/token-agent.sh' || true)"
    if [ "$old" != "$filtered" ]; then printf '%s\n' "$filtered" | crontab -; fi
  fi
  rm -f "$TSALON_DIR/run-agent.sh" "$TSALON_DIR"/schedule-v* "$TSALON_DIR"/schedule-upgrade-v*.sh "$TSALON_DIR/next-sync-after" 2>/dev/null || true
  echo "✓ T Salon Token Agent background scheduler removed. Local AI tool logs are untouched."
  exit 0
fi

HAS_SAVED_CREDS=0
if [ -s "$TSALON_DIR/credentials.json" ]; then
  HAS_SAVED_CREDS=1
fi

if [ "$DRY_RUN" -eq 1 ] && [ -z "$TOKEN" ]; then
  TOKEN="dry-run"
fi

if [ -z "$TOKEN" ] && [ "$HAS_SAVED_CREDS" -eq 0 ]; then
  echo "❌ Error: --token is required (or pass --dry-run for local checkup, or join first so ~/.tsalon/credentials.json exists)."
  exit 1
fi

# Values are embedded into a user-owned scheduler file. Restrict their syntax
# so a copied/modified install command cannot inject shell or XML fragments.
if [ -n "$TOKEN" ] && ! printf '%s' "$TOKEN" | grep -Eq '^[A-Za-z0-9._-]+$'; then
  echo "❌ Error: invalid upload token format."
  exit 1
fi
if ! printf '%s' "$HOST" | grep -Eq '^https?://[A-Za-z0-9./:_-]+$'; then
  echo "❌ Error: invalid host URL."
  exit 1
fi

SCHEDULE_VERSION_FILE="$TSALON_DIR/schedule-v5"
NEXT_SYNC_FILE="$TSALON_DIR/next-sync-after"
mkdir -p "$TSALON_DIR"
chmod 700 "$TSALON_DIR" 2>/dev/null || true

# Level-1 cooldown for scheduled background runs: exit BEFORE downloading any
# scripts or launching Node when still inside cooldown/backoff window AND
# scheduler is already migrated to v5 (never suppress a pending v4->v5 repair).
if [ "$SCHEDULED_RUN" -eq 1 ] && [ -f "$SCHEDULE_VERSION_FILE" ] && [ -f "$NEXT_SYNC_FILE" ]; then
  NEXT_EPOCH="$(sed -n '1p' "$NEXT_SYNC_FILE" 2>/dev/null || true)"
  NOW_EPOCH="$(date +%s 2>/dev/null || echo 0)"
  if printf '%s' "$NEXT_EPOCH" | grep -Eq '^[0-9]+$' && [ "$NOW_EPOCH" -lt "$NEXT_EPOCH" ]; then
    echo "⏭️ Cooldown active until $NEXT_EPOCH; skipping scheduled run (0 requests)."
    exit 0
  fi
fi

mark_schedule_v5() {
  printf '5\n' > "$SCHEDULE_VERSION_FILE"
  chmod 600 "$SCHEDULE_VERSION_FILE" 2>/dev/null || true
}

find_node() {
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  if command -v nodejs >/dev/null 2>&1; then
    command -v nodejs
    return 0
  fi

  # launchd/cron do not load interactive shell setup, so Homebrew/NVM/FNM/Volta/
  # Mise/ASDF/Nodenv Node must be discovered by absolute path.
  local nvm_dir="${NVM_DIR:-$HOME/.nvm}"
  local found=""
  local candidate=""
  for candidate in \
    /opt/homebrew/bin/node \
    /usr/local/bin/node \
    /opt/local/bin/node \
    "$HOME/.volta/bin/node" \
    "$HOME/.asdf/shims/node" \
    "$HOME/.nodenv/shims/node" \
    "$HOME/.local/share/mise/shims/node"; do
    if [ -x "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  # Versioned manager directories: pick the highest semantic version (not raw
  # glob order where v8 sorts after v22).
  local versioned=()
  for candidate in \
    "$nvm_dir"/versions/node/*/bin/node \
    "$HOME"/.fnm/node-versions/*/installation/bin/node \
    "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node \
    "$HOME"/.local/share/mise/installs/node/*/bin/node \
    /usr/local/n/versions/node/*/bin/node; do
    if [ -x "$candidate" ]; then versioned+=("$candidate"); fi
  done
  if [ "${#versioned[@]}" -gt 0 ]; then
    found="$(printf '%s\n' "${versioned[@]}" | awk -F/ '{
      ver = "";
      for (i = 1; i <= NF; i++) if ($i ~ /^v?[0-9]+\.[0-9]+/) ver = $i;
      sub(/^v/, "", ver);
      n = split(ver, p, ".");
      printf "%05d.%05d.%05d %s\n", p[1]+0, p[2]+0, p[3]+0, $0;
    }' | sort | tail -n 1 | cut -d' ' -f2-)"
    if [ -n "$found" ] && [ -x "$found" ]; then
      printf '%s\n' "$found"
      return 0
    fi
  fi
  return 1
}

CURL_BIN="$(command -v curl 2>/dev/null || true)"
if [ -z "$CURL_BIN" ] && [ -x /usr/bin/curl ]; then CURL_BIN=/usr/bin/curl; fi
if [ -z "$CURL_BIN" ]; then
  echo "❌ Error: curl is required."
  exit 1
fi

install_macos_launch_agent() {
  local label="tech.tsalon.token-agent"
  local launch_dir="$HOME/Library/LaunchAgents"
  local plist="$launch_dir/$label.plist"
  local runner="$TSALON_DIR/run-agent.sh"
  local uid
  uid="$(id -u)"

  local node_bin_dir=""
  local detected_node=""
  detected_node="$(find_node || true)"
  if [ -n "$detected_node" ]; then
    node_bin_dir="$(dirname "$detected_node")"
  fi

  local token_arg=""
  if [ -n "$TOKEN" ]; then
    token_arg="--token='$TOKEN' "
  fi
  mkdir -p "$launch_dir"
  cat > "$runner" <<EOF
#!/bin/bash
${node_bin_dir:+export PATH="$node_bin_dir:\$PATH"}
SCRIPT="\$(/usr/bin/curl -fsSL -H 'Cache-Control: no-cache' '$HOST/scripts/token-agent.sh?v=9')" || { echo "❌ Error: failed to download token-agent.sh in launchd."; exit 1; }
[ -n "\$SCRIPT" ] || { echo "❌ Error: downloaded empty token-agent.sh in launchd."; exit 1; }
exec /bin/bash -c "\$SCRIPT" -- ${token_arg}--host='$HOST' --scheduled-run
EOF
  chmod 700 "$runner"

  cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$runner</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key>
  <array>
    <dict>
      <key>Hour</key><integer>9</integer>
      <key>Minute</key><integer>17</integer>
    </dict>
    <dict>
      <key>Hour</key><integer>21</integer>
      <key>Minute</key><integer>17</integer>
    </dict>
  </array>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$TSALON_DIR/agent.log</string>
  <key>StandardErrorPath</key><string>$TSALON_DIR/agent.log</string>
</dict>
</plist>
EOF
  chmod 600 "$plist"

  # CRITICAL: Never run `launchctl bootout` on our OWN running LaunchAgent from
  # inside a `--scheduled-run` invocation — macOS launchd immediately sends
  # SIGTERM to this process group, killing the script before `bootstrap`,
  # `mark_schedule_v5`, or `agent.mjs` can execute! Updating `run-agent.sh` and
  # the plist in place preserves the live agent cleanly and takes effect on next run.
  if [ "$SCHEDULED_RUN" -eq 1 ] && [ "${XPC_SERVICE_NAME:-}" = "$label" ]; then
    echo "✓ macOS login agent runner & plist refreshed in place (skipping self-bootout)."
    return 0
  fi

  launchctl bootout "gui/$uid" "$plist" >/dev/null 2>&1 || true
  if launchctl bootstrap "gui/$uid" "$plist" >/dev/null 2>&1 || launchctl load "$plist" >/dev/null 2>&1; then
    echo "✓ macOS login agent installed (at login + daily at 09:17 and 21:17)."
    # Remove only our legacy cron entry after launchd is confirmed working.
    if command -v crontab >/dev/null 2>&1; then
      local old filtered
      old="$(crontab -l 2>/dev/null || true)"
      filtered="$(printf '%s\n' "$old" | grep -v 'tsalon.tech/scripts/token-agent.sh' || true)"
      if [ "$old" != "$filtered" ]; then printf '%s\n' "$filtered" | crontab -; fi
    fi
    return 0
  else
    echo "⚠️ Could not load the macOS login agent; the immediate upload will still run."
    return 1
  fi
}

install_linux_cron() {
  local token_arg=""
  if [ -n "$TOKEN" ]; then
    token_arg="--token='$TOKEN' "
  fi
  local reboot_line line
  reboot_line="@reboot /bin/bash -c \"\$(curl -fsSL -H 'Cache-Control: no-cache' '$HOST/scripts/token-agent.sh?v=9')\" -- ${token_arg}--host='$HOST' --scheduled-run >> '$TSALON_DIR/agent.log' 2>&1"
  line="17 9,21 * * * /bin/bash -c \"\$(curl -fsSL -H 'Cache-Control: no-cache' '$HOST/scripts/token-agent.sh?v=9')\" -- ${token_arg}--host='$HOST' --scheduled-run >> '$TSALON_DIR/agent.log' 2>&1"
  (crontab -l 2>/dev/null | grep -v 'tsalon.tech/scripts/token-agent.sh'; printf '%s\n' "$reboot_line" "$line") | crontab -
  echo "✓ Linux background upload installed (at startup + daily at 09:17 and 21:17)."
}

if [ "$SCHEDULED_RUN" -eq 0 ] && [ "$DRY_RUN" -eq 0 ] && [ "$INSTALL" -eq 1 ]; then
  if [ "$OS_NAME" = "Darwin" ]; then
    # RunAtLoad starts the first upload. Do not also continue into the manual
    # path, or a single install command submits two concurrent full ledgers.
    if install_macos_launch_agent; then
      mark_schedule_v5
      exit 0
    fi
  elif command -v crontab >/dev/null 2>&1; then
    install_linux_cron
    mark_schedule_v5
    if [ "$REGISTER_ONLY" -eq 1 ]; then
      exit 0
    fi
  fi
fi

RUN_LOCK_DIR="$TSALON_DIR/agent-run.lock"
RUN_LOCK_PID="$RUN_LOCK_DIR/pid"

release_run_lock() {
  rm -f "$RUN_LOCK_PID" 2>/dev/null || true
  rmdir "$RUN_LOCK_DIR" 2>/dev/null || true
}

acquire_run_lock() {
  if mkdir "$RUN_LOCK_DIR" 2>/dev/null; then
    printf '%s\n' "$$" > "$RUN_LOCK_PID"
    return 0
  fi

  local owner=""
  if [ -f "$RUN_LOCK_PID" ]; then owner="$(sed -n '1p' "$RUN_LOCK_PID" 2>/dev/null || true)"; fi
  if printf '%s' "$owner" | grep -Eq '^[0-9]+$' && kill -0 "$owner" 2>/dev/null; then
    return 1
  fi

  # mkdir is atomic, but publishing the PID is a second filesystem operation.
  # During that tiny window an empty/missing marker still belongs to a live run.
  if ! printf '%s' "$owner" | grep -Eq '^[0-9]+$'; then
    local now lock_mtime
    now="$(date +%s)"
    lock_mtime="$(stat -f '%m' "$RUN_LOCK_DIR" 2>/dev/null || stat -c '%Y' "$RUN_LOCK_DIR" 2>/dev/null || true)"
    if ! printf '%s' "$lock_mtime" | grep -Eq '^[0-9]+$' || [ $((now - lock_mtime)) -lt 900 ]; then
      return 1
    fi
  fi

  # The previous process died without running its trap. Reclaim only this
  # fixed, user-private lock directory, then race once to acquire it.
  rm -f "$RUN_LOCK_PID" 2>/dev/null || true
  rmdir "$RUN_LOCK_DIR" 2>/dev/null || true
  if mkdir "$RUN_LOCK_DIR" 2>/dev/null; then
    printf '%s\n' "$$" > "$RUN_LOCK_PID"
    return 0
  fi
  return 1
}

if ! acquire_run_lock; then
  echo "⏭️ Token Agent is already running; skipping this overlapping run."
  exit 0
fi
trap release_run_lock EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# Old 30-minute scheduled runners fetch the current bootstrap with
# --scheduled-run. Migrate exactly once while their existing upload lock is
# held: launchd's RunAtLoad may start a new process, but it observes this lock
# and exits before scanning/uploading. The current scheduled run continues as
# the one migration upload, so no second historical scan is created.
if [ "$SCHEDULED_RUN" -eq 1 ] && [ "$(cat "$SCHEDULE_VERSION_FILE" 2>/dev/null || true)" != "5" ]; then
  if [ "$OS_NAME" = "Darwin" ]; then
    if install_macos_launch_agent; then mark_schedule_v5; fi
  elif [ "$OS_NAME" = "Linux" ] && command -v crontab >/dev/null 2>&1; then
    install_linux_cron
    mark_schedule_v5
  fi
fi

NODE_CMD="$(find_node || true)"
if [ -z "$NODE_CMD" ]; then
  echo "❌ Error: Node.js was not found in PATH, Homebrew, NVM, or FNM."
  exit 1
fi

echo "⬇️ Downloading the latest Token Agent..."
if ! "$CURL_BIN" -fsSL "$HOST/scripts/codex-ledger.mjs" -o "$TSALON_DIR/codex-ledger.mjs" -H 'Cache-Control: no-cache'; then
  echo "❌ Error: could not download codex-ledger.mjs."
  exit 1
fi
if ! "$CURL_BIN" -fsSL "$HOST/scripts/agent.mjs" -o "$TSALON_DIR/agent.mjs" -H 'Cache-Control: no-cache'; then
  echo "❌ Error: could not download agent.mjs."
  exit 1
fi
if [ ! -s "$TSALON_DIR/sql-wasm.cjs" ]; then
  if ! "$CURL_BIN" -fsSL "$HOST/scripts/sql-wasm.cjs" -o "$TSALON_DIR/sql-wasm.cjs"; then
    echo "❌ Error: could not download sql-wasm.cjs."
    exit 1
  fi
fi
if [ ! -s "$TSALON_DIR/sql-wasm.wasm" ]; then
  if ! "$CURL_BIN" -fsSL "$HOST/scripts/sql-wasm.wasm" -o "$TSALON_DIR/sql-wasm.wasm"; then
    echo "❌ Error: could not download sql-wasm.wasm."
    exit 1
  fi
fi

if [ "$DRY_RUN" -eq 1 ]; then
  "$NODE_CMD" "$TSALON_DIR/agent.mjs" --dry-run --host="$HOST"
elif [ -n "$TOKEN" ] && [ "$SCHEDULED_RUN" -eq 1 ]; then
  "$NODE_CMD" "$TSALON_DIR/agent.mjs" --token="$TOKEN" --host="$HOST" --scheduled-run
elif [ -n "$TOKEN" ]; then
  "$NODE_CMD" "$TSALON_DIR/agent.mjs" --token="$TOKEN" --host="$HOST"
elif [ "$SCHEDULED_RUN" -eq 1 ]; then
  "$NODE_CMD" "$TSALON_DIR/agent.mjs" --sync --host="$HOST" --scheduled-run
else
  "$NODE_CMD" "$TSALON_DIR/agent.mjs" --sync --host="$HOST"
fi
