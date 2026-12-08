#!/usr/bin/env bash
# Checks the Mac app in its real window (WKWebView, the tauri:// origin, FSEvents, the shell's own
# commands), which no browser test reaches. Builds a probe copy of the app (Cargo feature `probe`,
# its own identifier and data, never published), runs checks.js in it against a new vault folder,
# then close.js, and prints what each reported. Exits non-zero when a check failed.
#
#   scripts/macos-probe/run.sh            build, then run
#   scripts/macos-probe/run.sh --no-build run the probe app built before
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
app="$repo/src-tauri/target/debug/bundle/macos/study-dom-probe.app"
work="$HOME/study-dom-probe"
out="$work/report.txt"

if [[ "${1:-}" != "--no-build" ]]; then
  . "$HOME/.cargo/env" 2>/dev/null || true
  (cd "$repo" && CI=true VITE_STUDY_DOM_PROBE=1 npx tauri build --debug --features probe \
    --bundles app \
    --config '{"identifier":"io.github.dominicklim4.studydom.probe","productName":"study-dom-probe"}')
  # The window's own build must never keep the probe hook: build it again without it.
  (cd "$repo" && npm run build:desktop >/dev/null)
fi

# The vault folder: an empty folder in the home folder (not a protected one, so no privacy prompt).
rm -rf "$work"
mkdir -p "$work/cofre"
data="$HOME/Library/Application Support/io.github.dominicklim4.studydom.probe"
rm -rf "$data" "$HOME/Library/WebKit/io.github.dominicklim4.studydom.probe" \
  "$HOME/Library/Caches/io.github.dominicklim4.studydom.probe"

run_phase() {
  local script="$1" end="$2"
  STUDY_DOM_PROBE="$here/$script" STUDY_DOM_PROBE_OUT="$out" STUDY_DOM_PROBE_PICK="$work/cofre" \
    "$app/Contents/MacOS/study-dom" >"$work/$script.log" 2>&1 &
  local pid=$!
  for _ in $(seq 1 600); do
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    if grep -q '^DONE$' "$out" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      echo "INFO $end: stopped after the checks" >>"$out"
      return
    fi
    sleep 0.5
  done
  if kill -0 "$pid" 2>/dev/null; then
    echo "FAIL $end: the app did not quit" >>"$out"
    kill "$pid" 2>/dev/null || true
  else
    wait "$pid" || true
    echo "INFO $end: the app quit" >>"$out"
  fi
}

note_has() {
  local mark="$1" note
  note="$(grep '^NOTE ' "$out" | tail -1 | cut -c6- || true)"
  if [[ -n "$note" ]] && grep -q "$mark" "$note"; then
    echo "PASS $2" >>"$out"
  else
    echo "FAIL $2: the note on disk lacks $mark" >>"$out"
  fi
}

: >"$out"
run_phase checks.js terminate
note_has QUIT-MARK-1 'quitting as the system asks saves what was typed first'
run_phase close.js close
note_has CLOSE-MARK-2 'closing the window saves what was typed first'

cat "$out"
if grep -q '^FAIL' "$out"; then exit 1; fi
