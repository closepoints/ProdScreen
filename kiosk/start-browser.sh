#!/usr/bin/env bash
# Started by cage (the kiosk compositor) as the kiosk user. Waits for the local agent,
# clears Chromium's "restore pages" state and opens the screen app full screen.
BROWSER_BIN="${1:-chromium}"
PROFILE="$HOME/.config/closepoints-chromium"
mkdir -p "$PROFILE/Default"

for _ in $(seq 1 60); do
  curl -fsS -o /dev/null http://127.0.0.1:8787/api/state && break
  sleep 1
done

# A power cut must not show "Chromium didn't shut down correctly"
if [ -f "$PROFILE/Default/Preferences" ]; then
  sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "$PROFILE/Default/Preferences"
fi

exec "$BROWSER_BIN" \
  --kiosk --ozone-platform=wayland \
  --user-data-dir="$PROFILE" \
  --noerrdialogs --disable-infobars --disable-session-crashed-bubble --no-first-run \
  --disable-features=Translate,TranslateUI,MediaRouter --disable-translate \
  --disable-pinch --overscroll-history-navigation=0 \
  --check-for-update-interval=31536000 --disable-component-update \
  --password-store=basic --autoplay-policy=no-user-gesture-required \
  --disk-cache-size=33554432 \
  http://127.0.0.1:8787/
