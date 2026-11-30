#!/usr/bin/env bash
# Launches the ZORA mirror page fullscreen in Firefox and keeps it running.
#
#   MIRROR_URL   page to open      (default: the deployed app's /screen)
#   MIRROR_NAME  name phones see   (default: ZORA Mirror)
#
# Everything the screen needs to stay paired (its secret key) lives in this
# Firefox profile's localStorage, so keep the profile directory between boots.
set -uo pipefail

APP_URL="${MIRROR_URL:-https://capstone-blush-iota.vercel.app/screen}"
NAME="${MIRROR_NAME:-ZORA Mirror}"
HERE="$(cd "$(dirname "$0")" && pwd)"

# Snap-packaged Firefox (Ubuntu 22.04 / JetPack 6) cannot read hidden folders
# in $HOME, so its profile has to live under ~/snap/firefox/common.
if command -v snap >/dev/null 2>&1 && snap list firefox >/dev/null 2>&1; then
  PROFILE="${MIRROR_PROFILE:-$HOME/snap/firefox/common/zora-mirror}"
else
  PROFILE="${MIRROR_PROFILE:-$HOME/.zora-mirror-firefox}"
fi
mkdir -p "$PROFILE"
cp "$HERE/user.js" "$PROFILE/user.js"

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

# Relaunch if Firefox exits or crashes.
while true; do
  echo "[zora-mirror] opening $URL"
  firefox --kiosk --no-remote --profile "$PROFILE" "$URL"
  sleep 2
done
