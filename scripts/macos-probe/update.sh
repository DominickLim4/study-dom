#!/usr/bin/env bash
# The Mac app's updates end to end, on this computer, with a test key (never the real one): an old
# probe build (version 0.0.1) installed in a folder of its own finds a newer version on a local
# server, installs it and opens it; then a tampered signature and a signature for another version
# are refused, leaving the app as it was.
#
#   scripts/macos-probe/update.sh <new .app> <its version> <test key dir with test.key(.pub)> [page|shell]
#
# `page` (the default) drives it from the page, as the person does (the notice, Atualizar). `shell`
# makes the same plugin calls from the shell right after the app starts, without the page: for a
# computer whose screen is locked, where WebKit holds the page.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
new_app="$1" new_version="$2" keys="$3" mode="${4:-page}"
work="$HOME/study-dom-probe/update"
port=8765
out="$work/report.txt"
pub="$(cat "$keys/test.key.pub")"
tauri="$repo/node_modules/.bin/tauri"

pkill -f "http.server $port" 2>/dev/null || true
rm -rf "$work" && mkdir -p "$work/apps" "$work/www"
. "$HOME/.cargo/env" 2>/dev/null || true

# The old app: the probe build at 0.0.1, looking for updates on the local server, checked with
# the test key. Plain http only for this local test.
config=$(cat <<JSON
{"identifier":"io.github.dominicklim4.studydom.probe","productName":"study-dom-probe","version":"0.0.1",
 "plugins":{"updater":{"pubkey":"$pub","endpoints":["http://127.0.0.1:$port/latest.json"],
 "dangerousInsecureTransportProtocol":true}}}
JSON
)
(cd "$repo" && CI=true VITE_STUDY_DOM_PROBE=1 "$tauri" build --debug --features probe --bundles app --config "$config" >"$work/build.log" 2>&1)
(cd "$repo" && npm run build:desktop >/dev/null)

# The update archive, as the release makes it: the .app alone at the top, no extended attributes.
COPYFILE_DISABLE=1 tar -czf "$work/www/study-dom.app.tar.gz" -C "$(dirname "$new_app")" "$(basename "$new_app")"
sign() { TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" "$tauri" signer sign -f "$keys/test.key" --app-version "$1" "$2" >/dev/null; cat "$2.sig"; }
manifest() {
  cat >"$work/www/latest.json" <<JSON
{"version":"$1","notes":"","pub_date":"2026-12-08T00:00:00Z","platforms":{
 "darwin-aarch64":{"signature":"$2","url":"http://127.0.0.1:$port/study-dom.app.tar.gz"},
 "darwin-x86_64":{"signature":"$2","url":"http://127.0.0.1:$port/study-dom.app.tar.gz"}}}
JSON
}

python3 -m http.server "$port" --bind 127.0.0.1 --directory "$work/www" >"$work/server.log" 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true; pkill -f "$work/apps/" 2>/dev/null || true' EXIT
sleep 1

installed="$work/apps/study-dom-probe.app"
run_case() {
  local name="$1"
  rm -rf "$installed" && cp -R "$repo/src-tauri/target/debug/bundle/macos/study-dom-probe.app" "$installed"
  : >"$out"
  if [[ "$mode" == shell ]]; then
    STUDY_DOM_PROBE_UPDATE=1 STUDY_DOM_PROBE_OUT="$out" "$installed/Contents/MacOS/study-dom" >"$work/$name.log" 2>&1 &
  else
    STUDY_DOM_PROBE="$here/update.js" STUDY_DOM_PROBE_OUT="$out" "$installed/Contents/MacOS/study-dom" >"$work/$name.log" 2>&1 &
  fi
  for _ in $(seq 1 360); do grep -q '^DONE$' "$out" 2>/dev/null && break; sleep 0.5; done
  sleep 3
  local version
  version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$installed/Contents/Info.plist")"
  local running
  running="$(pgrep -f "$installed/Contents/MacOS/" | wc -l | tr -d ' ')"
  echo "== $name: installed version $version, processes from it: $running"
  sed 's/^/   /' "$out"
  pkill -f "$installed/Contents/MacOS/" 2>/dev/null || true
  sleep 1
}

# A signature from another key over the same archive: refused.
cp "$work/www/study-dom.app.tar.gz" "$work/other.tar.gz"
TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" "$tauri" signer generate --ci -p "" -w "$work/other.key" -f >/dev/null
manifest "$new_version" "$(TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" "$tauri" signer sign -f "$work/other.key" --app-version "$new_version" "$work/other.tar.gz" >/dev/null; cat "$work/other.tar.gz.sig")"
run_case tampered-signature

# The right key, signed for this version, announced as another: refused.
good="$(sign "$new_version" "$work/www/study-dom.app.tar.gz")"
manifest "99.0.0" "$good"
run_case wrong-version

# The right key and version: installed, and the new app opens.
manifest "$new_version" "$good"
run_case good
