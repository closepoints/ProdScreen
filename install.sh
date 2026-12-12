#!/usr/bin/env bash
# ClosePoints Production Screens - Raspberry Pi installer.
#
#   From a checkout:   sudo ./install.sh
#   Straight from Git: curl -fsSL https://raw.githubusercontent.com/closepoints/ProdScreen/main/install.sh | sudo bash
#
# Options (environment variables):
#   CPS_REPO_URL   Git URL to install from when the script runs without a checkout
#   CPS_BRANCH     branch to follow for updates (default: main)
#   GITHUB_TOKEN   read-only token, only needed while the repository is private
#   CPS_HUB_URL    hub base URL (default: https://closepoints.com/api/screens/v1)
#   CPS_DEMO=1     start in demo mode (no hub calls)
#
# Safe to run again: it only (re)applies packages, users, services and settings.
set -euo pipefail

INSTALL_DIR=/opt/closepoints-screen
CONFIG_DIR=/etc/closepoints-screen
STATE_DIR=/var/lib/closepoints-screen
BRANCH="${CPS_BRANCH:-main}"
REPO_URL="${CPS_REPO_URL:-https://github.com/closepoints/ProdScreen.git}"
AGENT_USER=cpscreen
KIOSK_USER=kiosk

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run with sudo."
case "$(uname -m)" in aarch64|armv7l|armv6l) ;; *) echo "Warning: not a Raspberry Pi CPU ($(uname -m)); continuing." ;; esac

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"

say "Installing packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
BROWSER_PKG=chromium
apt-cache show chromium >/dev/null 2>&1 || BROWSER_PKG=chromium-browser
apt-get install -y -qq --no-install-recommends \
  "$BROWSER_PKG" cage git python3 ca-certificates fonts-dejavu-core v4l-utils curl >/dev/null
BROWSER_BIN="$(command -v chromium || command -v chromium-browser)"
[ -n "$BROWSER_BIN" ] || die "Chromium did not install."

say "Getting the screen software"
if [ -n "${GITHUB_TOKEN:-}" ]; then
  git config --system credential.helper "store --file=$CONFIG_DIR/git-credentials"
  mkdir -p "$CONFIG_DIR"
  printf 'https://x-access-token:%s@github.com\n' "$GITHUB_TOKEN" > "$CONFIG_DIR/git-credentials"
  chmod 600 "$CONFIG_DIR/git-credentials"
fi
if [ -d "$SRC_DIR/agent" ] && [ -d "$SRC_DIR/app" ] && [ "$SRC_DIR" != "$INSTALL_DIR" ]; then
  [ -n "$REPO_URL" ] || REPO_URL="$(git -C "$SRC_DIR" remote get-url origin 2>/dev/null || true)"
  rm -rf "$INSTALL_DIR.new"
  cp -a "$SRC_DIR" "$INSTALL_DIR.new"
  rm -rf "$INSTALL_DIR"
  mv "$INSTALL_DIR.new" "$INSTALL_DIR"
elif [ ! -d "$INSTALL_DIR/.git" ]; then
  [ -n "$REPO_URL" ] || die "Set CPS_REPO_URL to the GitHub repository URL."
  git clone --branch "$BRANCH" "$REPO_URL" "$INSTALL_DIR"
fi
git config --system --add safe.directory "$INSTALL_DIR" || true
if [ -n "$REPO_URL" ] && [ -d "$INSTALL_DIR/.git" ]; then
  git -C "$INSTALL_DIR" remote set-url origin "$REPO_URL" 2>/dev/null || git -C "$INSTALL_DIR" remote add origin "$REPO_URL"
fi
echo "$BRANCH" > "$INSTALL_DIR/.branch"
chmod +x "$INSTALL_DIR"/install.sh "$INSTALL_DIR"/scripts/*.sh "$INSTALL_DIR"/kiosk/*.sh

say "Creating users"
id "$AGENT_USER" >/dev/null 2>&1 || useradd --system --home-dir "$STATE_DIR" --shell /usr/sbin/nologin "$AGENT_USER"
usermod -aG video "$AGENT_USER"
id "$KIOSK_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$KIOSK_USER"
usermod -aG video,render,input,audio "$KIOSK_USER"
passwd -l "$KIOSK_USER" >/dev/null

say "Writing configuration"
mkdir -p "$CONFIG_DIR" "$STATE_DIR"
if [ ! -f "$CONFIG_DIR/config.json" ]; then
  cat > "$CONFIG_DIR/config.json" <<JSON
{
  "hubBaseUrl": "${CPS_HUB_URL:-https://closepoints.com/api/screens/v1}",
  "demoMode": $([ "${CPS_DEMO:-0}" = "1" ] && echo true || echo false),
  "payloadPollSeconds": 3,
  "commandPollSeconds": 10,
  "cec": true
}
JSON
fi
chown -R "$AGENT_USER":"$AGENT_USER" "$STATE_DIR"
chmod 750 "$STATE_DIR"
cat > /etc/sudoers.d/closepoints-screen <<SUDO
$AGENT_USER ALL=(root) NOPASSWD: /usr/bin/systemctl reboot
SUDO
chmod 440 /etc/sudoers.d/closepoints-screen
visudo -cf /etc/sudoers.d/closepoints-screen >/dev/null

say "Hiding the mouse pointer"
python3 "$INSTALL_DIR/kiosk/make-blank-cursor.py" /usr/share/icons

say "Installing services"
install -m 644 "$INSTALL_DIR/system/pam-cage" /etc/pam.d/cage
for unit in closepoints-agent.service closepoints-kiosk.service closepoints-update.service closepoints-update.timer; do
  sed -e "s|@INSTALL_DIR@|$INSTALL_DIR|g" -e "s|@KIOSK_USER@|$KIOSK_USER|g" -e "s|@AGENT_USER@|$AGENT_USER|g" \
      -e "s|@BROWSER_BIN@|$BROWSER_BIN|g" "$INSTALL_DIR/system/$unit" > "/etc/systemd/system/$unit"
done

# The kiosk owns the screen: no desktop, no login prompt on the first console.
for dm in lightdm gdm3 sddm; do systemctl disable --now "$dm" >/dev/null 2>&1 || true; done
systemctl disable getty@tty1.service >/dev/null 2>&1 || true
systemctl set-default graphical.target >/dev/null

systemctl daemon-reload
systemctl enable closepoints-agent.service closepoints-kiosk.service closepoints-update.timer >/dev/null
systemctl restart closepoints-agent.service
systemctl restart closepoints-update.timer
# Show the first console now (the desktop may have left the Pi on tty7)
command -v chvt >/dev/null 2>&1 && chvt 1 || true
systemctl restart closepoints-kiosk.service

say "Done"
echo "Version:  $(cat "$INSTALL_DIR/VERSION")"
echo "Config:   $CONFIG_DIR/config.json"
echo "Logs:     journalctl -u closepoints-agent -u closepoints-kiosk -f"
echo "The screen shows the app within a few seconds. Updates are checked every 10 minutes."
