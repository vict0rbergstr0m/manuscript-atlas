#!/usr/bin/env bash
# Measures the map in headless Firefox: hit tests, pan and zoom frames. See app/map/bench.ts.
#
#   cli/map-bench.sh [base url] [path ...]
#   cli/map-bench.sh http://127.0.0.1:3000 "/map?bench" "/map?bench&ablate=glyphs"
#
# The server must run (npm run build && npm run start). The page is opened with the manuscript the app
# remembers for the Reverence book, chosen the way the app does it, by the atlas-manuscript cookie. Set
# MANUSCRIPT_COOKIE=name=value to use another. Each path gets a fresh profile, and one line of JSON is printed.
set -euo pipefail

base=${1:-http://127.0.0.1:3000}
[ $# -gt 0 ] && shift
[ $# -gt 0 ] || set -- "/map?bench"

# The id the app gives the master file (local-file: and the SHA-256 of its path); the registry in .local/manuscripts holds it.
master="/home/victor/My-Obsidian-Vault/Reverence-book/Book 1 - The Tragedy of Gabriel/Manuscript Atlas/manuscript.json"
cookie=${MANUSCRIPT_COOKIE:-"atlas-manuscript=local-file:$(printf %s "$master" | sha256sum | cut -d' ' -f1)"}

for path in "$@"; do
  profile=$(mktemp -d)
  out=$profile/stdout.log
  cat > "$profile/user.js" <<'PREFS'
user_pref("devtools.console.stdout.content", true);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("browser.aboutwelcome.enabled", false);
// Timers at full precision, so hit tests of a fraction of a millisecond show.
user_pref("privacy.reduceTimerPrecision", false);
user_pref("privacy.resistFingerprinting", false);
PREFS
  # Firefox keeps cookies in cookies.sqlite; the host is the base URL's, and the cookie lasts a day.
  python3 -I - "$profile/cookies.sqlite" "$base" "$cookie" <<'PY'
import sqlite3, sys, time
from urllib.parse import urlparse
file, base, cookie = sys.argv[1:]
name, value = cookie.split("=", 1)
now = int(time.time())
db = sqlite3.connect(file)
db.execute("""CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT,
  expiry INTEGER, lastAccessed INTEGER, creationTime INTEGER, isSecure INTEGER, isHttpOnly INTEGER, inBrowserElement INTEGER DEFAULT 0, sameSite INTEGER DEFAULT 0,
  schemeMap INTEGER DEFAULT 0, isPartitionedAttributeSet INTEGER DEFAULT 0, updateTime INTEGER, CONSTRAINT moz_uniqueid UNIQUE (name, host, path, originAttributes))""")
db.execute("INSERT INTO moz_cookies (name, value, host, path, expiry, lastAccessed, creationTime, isSecure, isHttpOnly, sameSite, schemeMap, updateTime) VALUES (?,?,?,'/',?,?,?,0,1,0,2,?)",
  (name, value, urlparse(base).hostname, (now + 86400) * 1000, now * 1000000, now * 1000000, now * 1000))
db.commit()
PY
  /usr/bin/firefox --headless --no-remote --profile "$profile" --window-size 1600,1000 "$base$path" > "$out" 2>&1 &
  pid=$!
  line=
  for _ in $(seq 90); do
    line=$(grep -m1 'MAP-BENCH ' "$out" || true)
    [ -n "$line" ] && break
    sleep 1
  done
  kill "$pid" 2>/dev/null || true
  pkill -f -- "--profile $profile" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  # Firefox prints the logged text as a quoted string, so the JSON inside has its quotes escaped.
  if [ -n "$line" ]; then line=${line#*MAP-BENCH }; line=${line%\"}; echo "${line//\\\"/\"}"; else echo "No MAP-BENCH line for $path within 90 s" >&2; fi
  rm -rf "$profile"
done
