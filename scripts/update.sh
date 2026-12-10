#!/usr/bin/env bash
# Pulls the latest release of the screen software and applies it. Run by
# closepoints-update.timer every 10 minutes and two minutes after boot.
set -euo pipefail
INSTALL_DIR=/opt/closepoints-screen
BRANCH="$(cat "$INSTALL_DIR/.branch" 2>/dev/null || echo main)"
cd "$INSTALL_DIR"
[ -d .git ] || { echo "Not a git checkout; updates disabled."; exit 0; }

git fetch --quiet origin "$BRANCH"
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse "origin/$BRANCH")"
[ "$LOCAL" = "$REMOTE" ] && exit 0

echo "Updating $LOCAL -> $REMOTE"
INSTALLER_CHANGED=0
git diff --quiet "$LOCAL" "$REMOTE" -- install.sh system/ || INSTALLER_CHANGED=1
git reset --quiet --hard "origin/$BRANCH"
chmod +x install.sh scripts/*.sh kiosk/*.sh

if [ "$INSTALLER_CHANGED" = "1" ]; then
  echo "Services changed: running the installer again"
  ./install.sh
else
  # The screen app notices the new VERSION through the agent and reloads itself
  systemctl restart closepoints-agent.service
fi
