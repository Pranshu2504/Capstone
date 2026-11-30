#!/usr/bin/env bash
# Launches the ZORA mirror page fullscreen and keeps it running.
#
#   MIRROR_URL      page to open     (default: the deployed app's /screen)
#   MIRROR_NAME     name phones see  (default: ZORA Mirror)
#   MIRROR_BROWSER  firefox (default) | chromium
#
# iKawn's live SDK currently supports desktop Chrome/Edge only. If iKawn
# try-on fails under Firefox, run with MIRROR_BROWSER=chromium (or let the
# screen fall back to Decart, if DECART_API_KEY is set on the server).
#
# The screen's pairing identity lives in the browser profile's localStorage,
# so keep the profile directory between boots. Switching browsers gives the
# screen a new identity: re-pair phones once.
set -uo pipefail

APP_URL="${MIRROR_URL:-https://capstone-blush-iota.vercel.app/screen}"
NAME="${MIRROR_NAME:-ZORA Mirror}"
BROWSER="${MIRROR_BROWSER:-firefox}"
HERE="$(cd "$(dirname "$0")" && pwd)"

# Snap-packaged browsers (Ubuntu 22.04 / JetPack 6) cannot read hidden folders
# in $HOME, so their profiles live under ~/snap/<name>/common.
profile_dir() {
  local snap_name="$1" fallback="$2"
  if command -v snap >/dev/null 2>&1 && snap list "$snap_name" >/dev/null 2>&1; then
    echo "${MIRROR_PROFILE:-$HOME/snap/$snap_name/common/zora-mirror}"
  else
    echo "${MIRROR_PROFILE:-$fallback}"
  fi
}

case "$BROWSER" in
  firefox)
    PROFILE="$(profile_dir firefox "$HOME/.zora-mirror-firefox")"
    mkdir -p "$PROFILE"
    cp "$HERE/user.js" "$PROFILE/user.js"
    launch() { firefox --kiosk --no-remote --profile "$PROFILE" "$1"; }
    ;;
  chromium)
    CHROMIUM_BIN="$(command -v chromium-browser || command -v chromium || true)"
    [ -n "$CHROMIUM_BIN" ] || { echo "Chromium is not installed: sudo apt install chromium-browser"; exit 1; }
    PROFILE="$(profile_dir chromium "$HOME/.zora-mirror-chromium")"
    mkdir -p "$PROFILE"
    # --use-fake-ui-for-media-stream grants the camera without a prompt. Like the
    # Firefox profile, this profile must only ever open the mirror page.
    launch() {
      "$CHROMIUM_BIN" --kiosk --user-data-dir="$PROFILE" \
        --use-fake-ui-for-media-stream \
        --autoplay-policy=no-user-gesture-required \
        --noerrdialogs --disable-infobars --no-first-run \
        --disable-session-crashed-bubble --disable-features=Translate \
        "$1"
    }
    ;;
  *)
    echo "MIRROR_BROWSER must be firefox or chromium"; exit 1 ;;
esac

# Keep the monitor awake.
xset s off -dpms s noblank 2>/dev/null || true
gsettings set org.gnome.desktop.session idle-delay 0 2>/dev/null || true
gsettings set org.gnome.desktop.screensaver lock-enabled false 2>/dev/null || true

# Hide the mouse pointer if unclutter is installed (sudo apt install unclutter).
command -v unclutter >/dev/null 2>&1 && (unclutter -idle 1 -root &)

# Wait for the network before opening the page (Wi-Fi can lag behind login).
until curl -sf -o /dev/null --max-time 5 "$APP_URL"; do
  echo "[zora-mirror] waiting for $APP_URL ..."
  sleep 3
done

SEP='?'; [[ "$APP_URL" == *\?* ]] && SEP='&'
URL="${APP_URL}${SEP}name=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$NAME")"

# Relaunch if the browser exits or crashes.
while true; do
  echo "[zora-mirror] opening $URL in $BROWSER"
  launch "$URL"
  sleep 2
done
