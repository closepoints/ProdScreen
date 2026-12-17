# ClosePoints Production Screens — Raspberry Pi

The shop-floor side of ClosePoints Production Screens. A Raspberry Pi boots straight into a
full-screen Chromium kiosk that shows live production figures calculated in Business Central.

```
Business Central ──(on every change + refresh: PUT payload)──▶ hub (closepoints.com) ◀──(poll every 3 s)── Pi agent ──▶ kiosk browser
```

* **agent/** – Python (standard library only). Registers the device with the hub, shows a pairing
  code, fetches the screen data and the remote commands, switches the TV over HDMI-CEC, and serves
  the app on `http://127.0.0.1:8787` (local only). State: `/var/lib/closepoints-screen`.
* **app/** – the screen: HTML/CSS/JS on a 1920×1080 stage scaled to any TV. Draws the payload that
  Business Central built (schema 1, see the BC app's README). Fonts are bundled (Inter, Barlow Semi
  Condensed, SIL OFL), so the screen works offline.
* **Demo** – without a hub (or with `"demoMode": true`) the app runs a built-in bakery demo that
  cycles through the three standard layouts. Open `app/index.html?demo=0` (or 1, 2) in any browser
  to look at a single view; add `&light=1` for the white background.
* **The same app inside Business Central** – the BC app's *Show Here* page runs `app/app.js` and
  `app/style.css` as a control add-in (copies in the BC repo, `src/Screen/ControlAddIn`), with
  `window.ClosePointsEmbedded` set: nothing is fetched and Business Central hands in the payload through
  `window.ClosePointsScreen.show()`. Change both copies together.
* **Background** – `screen.background` in the payload: `black` (default) or `white`.
* **Week table** – widget `WeekTable` (management): per line the last seven days and today with rolling
  totals, columns and values as Business Central sends them (`columns`, `rows`, `totals`, `unit`).
* **kiosk/**, **system/** – cage (Wayland kiosk compositor) + Chromium on tty1 as user `kiosk`,
  the agent as system user `cpscreen`, and an update timer.

## Install

On a Raspberry Pi 4/5 with Raspberry Pi OS (64-bit, Lite or Desktop — the desktop is switched off):

```bash
# public repository
curl -fsSL https://raw.githubusercontent.com/closepoints/ProdScreen/main/install.sh | sudo CPS_REPO_URL=https://github.com/closepoints/ProdScreen.git bash

# private repository (token with read access to contents)
git clone https://github.com/closepoints/ProdScreen.git && cd ProdScreen
sudo GITHUB_TOKEN=github_pat_xxx ./install.sh
```

Options: `CPS_HUB_URL`, `CPS_DEMO=1`, `CPS_BRANCH`. Settings live in
`/etc/closepoints-screen/config.json`; restart with `sudo systemctl restart closepoints-agent`.

## Deploy

Push to `main` and bump `VERSION`. Every Pi checks every 10 minutes (and 2 minutes after boot),
pulls, restarts the agent, and the screen reloads itself when it sees the new version. Changes to
`install.sh` or `system/` re-run the installer on the device.

## Hub contract (device side)

| Call | Answer |
|---|---|
| `POST /devices/register` `{model, serial, hostname, version, deviceId?}` | `200 {deviceId, deviceToken, accessCode?, expiresAt?}` — access code while unpaired |
| `GET /devices/{id}/payload` (Bearer deviceToken, `If-None-Match` with the last ETag; with `pages` the screen shows each page for `secondsPerPage` in turn) | `200` payload (with an `ETag` header) · `304` unchanged · `204` nothing yet · `401/404` unknown → register again |
| `GET /devices/{id}/commands` (Bearer) | `200 [{id, command}]` — identify, reload, restart, unpair, screen-on, screen-off |
| `POST /devices/{id}/commands/{cmdId}/ack` (Bearer) | `204` |

## Useful commands

```bash
journalctl -u closepoints-agent -f          # agent log
journalctl -u closepoints-kiosk -f          # browser / compositor log
sudo systemctl restart closepoints-kiosk    # restart the screen
sudo /opt/closepoints-screen/scripts/update.sh   # update now
curl -s localhost:8787/api/state            # what the screen sees
```
