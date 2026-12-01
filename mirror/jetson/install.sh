#!/usr/bin/env bash
# One-time setup on the Jetson: start the mirror automatically at login.
#   ./install.sh                      uses the deployed app
#   MIRROR_URL=http://192.168.1.20:5173/screen ./install.sh   any other URL
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
chmod +x "$HERE/start-mirror.sh"

if [ "${MIRROR_BROWSER:-chromium}" = firefox ]; then
  command -v firefox >/dev/null || { echo "Firefox is not installed: sudo apt install firefox"; exit 1; }
else
  command -v google-chrome >/dev/null || command -v chromium-browser >/dev/null || command -v chromium >/dev/null ||
    { echo "Chrome/Chromium is not installed: sudo apt install chromium-browser"; exit 1; }
fi

mkdir -p "$HOME/.config/autostart"
cat > "$HOME/.config/autostart/zora-mirror.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=ZORA Mirror
Exec=env MIRROR_URL=${MIRROR_URL:-https://capstone-blush-iota.vercel.app/screen} MIRROR_NAME="${MIRROR_NAME:-ZORA Mirror}" MIRROR_BROWSER=${MIRROR_BROWSER:-chromium} $HERE/start-mirror.sh
X-GNOME-Autostart-enabled=true
DESKTOP

echo "Installed. The mirror starts at the next login; run $HERE/start-mirror.sh to start it now."
echo "Tip: enable automatic login (Settings → Users) so it comes up after a power cut."
