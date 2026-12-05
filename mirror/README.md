# ZORA Mirror — phone-controlled try-on screen

The monitor shows a fullscreen web page (`/screen`). Your phone pairs with it and
controls it: wake it, put a wardrobe piece on the person standing in front of
it, describe a look, push today's outfit, grab a snapshot.

The live try-on runs on one of two providers, streamed over WebRTC:

| Provider | Key | Notes |
| --- | --- | --- |
| [iKawn Mirror](https://platform.ikawn.com/documentation) | `IKAWN_API_KEY` | $0.008/s. Its SDK supports desktop Chrome and Edge only for now. |
| [Decart Lucy VTON](https://docs.platform.decart.ai) | `DECART_API_KEY` | $0.02/s. Works in Firefox (the screen asks for VP8). |

`TRYON_PROVIDER` (`ikawn` or `decart`) picks which one goes first. If the other
key is also set, it's the **automatic fallback**: when the first can't start a
session (no credit, unsupported browser, outage), the screen says so and
switches. The phone shows which provider is live.

```
 Phone (ZORA app → Screen)                   Monitor (Chrome kiosk, /screen)
        │  command  ▲ state/reply                 ▲ command   │ state/reply
        ▼           │                             │           ▼
      ┌──────────────────── backend  /ws/mirror ────────────────────┐
      │ pairing codes · relays commands · caches screen state       │
      │ POST /api/mirror/decart-token → short-lived Decart token    │
      └─────────────────────────────────────────────────────────────┘
                                                  │
      POST /api/mirror/ikawn-session → iKawn session (account key stays here)
                     webcam ──► iKawn or Decart (WebRTC) ──► dressed video on the monitor
```

The Jetson does no inference: it runs Chrome, the webcam and the page.
The monitor never talks to the phone directly, so the two don't need to share a
network. Both only need internet access to the backend.

## Pairing

1. The screen shows a 6-digit code and a QR code.
2. Scan the QR code with the phone's camera (this opens the web app and pairs
   it), or open the ZORA app → monitor icon at the top of the home tab → enter
   the code.
3. The phone remembers the screen. Next time it reconnects without the code.

To revoke every paired phone, send **Reset pairing** (or press `R` twice on a
keyboard attached to the Jetson). The screen gets a new code.

Codes and phone tokens are HMACs of the screen's secret key, so no database is
involved. Set `MIRROR_SECRET` on the server so they survive restarts.

## What the phone can do

| Phone | Screen |
| --- | --- |
| Wake / Sleep | camera on (plain mirror) / clock, weather and outfit card |
| Tap a wardrobe item | live try-on of that piece (opens a Decart session) |
| Tap a top, then a bottom (or add photos one by one) | both worn together (one stitched outfit image) |
| Describe a look | live try-on from text, e.g. "a red leather jacket" |
| Photo | live try-on from a garment photo on the phone |
| Clear | back to the plain mirror; ends the paid Decart session |
| Show today's look | outfit card on the idle screen |
| Snapshot | the current frame, sent back to the phone |

**Billing guard.** Both providers bill per connected second, including time
when nobody is moving. The screen closes an unattended session after 1.5
minutes on iKawn or 3 minutes on Decart (`?autostop=` minutes overrides both).
It turns the camera off after 10 idle minutes (`?sleep=`).

**Garment images.** With a photo (from the wardrobe or the phone), iKawn runs
in `tryon` mode against that reference. Without one (for example, the demo
wardrobe's colour-only items, or a typed description), it switches to a
prompt-driven `video_edit` session. Changing between the two modes reconnects
once.

## Wearing several garments at once

Both iKawn and Decart take **one** reference image per update, and a new image
replaces the old one. So the phone keeps a **Wearing now** list, and the screen
stitches its photos into a single outfit image (tops above bottoms, on white)
and asks for the complete outfit.

- Each garment you tap, or each photo you add with **Photos** (then answer
  *Top / Bottom / Full outfit*), is **added** to what you're wearing.
- A new top replaces the old top, and the same goes for bottoms. A full outfit
  (dress, jumpsuit) replaces everything. Tap a worn garment again, or ✕ it in
  the tray, to take it off.
- One photo at a time works, which matters because some phones' pickers only
  allow one selection.

Tested live on iKawn with a T-shirt and trousers: both were applied from the
one stitched image. Keep the wearer's legs in the camera's view, or bottoms
have nowhere to go.

## Setting up the Jetson

You need a **USB (UVC) webcam**. Jetson CSI ribbon cameras are not visible to
browsers.

```bash
git clone <this repo> ~/zora && cd ~/zora/mirror/jetson
./install.sh            # autostart at login
./start-mirror.sh       # or start it right now
```

`start-mirror.sh` opens `https://capstone-blush-iota.vercel.app/screen` in
`firefox --kiosk` with a dedicated profile ([user.js](jetson/user.js)) that:

- grants the camera without a prompt (nobody is there to click "Allow");
- allows autoplay and keeps WebRTC on;
- suppresses first-run, crash-restore and update pages.

It also keeps the monitor from blanking and relaunches the browser if it exits.
Use another URL or name with
`MIRROR_URL=… MIRROR_NAME="Hall mirror" ./start-mirror.sh`.

Turn on automatic login (Settings → Users) so the mirror returns after a power cut.

> The profile auto-grants camera access to **any** page it opens. It only ever
> opens the mirror page; don't use it for browsing.

### Page options

`/screensaver` is the same page opening on the home dashboard (clock, weather,
today's look) instead of the camera view, and returning there when left alone.
It takes the same options.

Append these to the `/screen` URL:

| Param | Default | Meaning |
| --- | --- | --- |
| `api` | build's `VITE_API_URL` | backend URL, e.g. a laptop on the LAN |
| `app` | this origin | app URL that the QR code points to |
| `name` | `ZORA Mirror` | name the phone shows |
| `autostop` | `1.5` iKawn / `3` Decart | minutes before an unattended try-on session closes |
| `sleep` | `10` | minutes before the idle camera turns off |
| `fast` | off | `1` = Decart fast mode (lower latency, 2× price) |
| `provider` | server's choice | `ikawn` or `decart` forces one provider, with no fallback |
| `lat`, `lon`, `city` | from the screen's IP | weather location |
| `glass` | frosted | `lite` = solid smoked panels instead of blur, if the Jetson's GPU struggles |

### Layout

The page is designed for a **900 × 1600 portrait** monitor (9:16) and scales to
fit any other size. If the monitor is a landscape panel turned on its side,
rotate the display in the Jetson's settings (Displays → Rotation → Portrait) so
the desktop itself is portrait.

- **Idle:** clock and weather card, greeting, today's look (when the phone sends
  one), and the pairing QR. Once a phone is connected the QR becomes a short hint.
- **Mirror / try-on:** frosted cards float over the camera: clock and connection
  at the top, which body areas are dressed on the left, the current look on the
  right, and the garments being worn along the bottom.

If the webcam is mounted landscape, the portrait screen shows the centre of its
picture (cropped), so stand where you appear centred.

Keys: `M` mirror · `I` idle · `F` fullscreen · `R` `R` reset pairing.

### Browser choice

- **Chrome / Chromium** (default): iKawn's SDK officially supports Chrome and
  Edge. The scripts use `google-chrome`, `chromium-browser` or `chromium`,
  whichever is installed.
- **Firefox**: still works with `MIRROR_BROWSER=firefox`; the page then asks
  Decart for VP8. Switching browsers gives the screen a new identity, so pair
  your phone again once.

### What the screen shows, and where it comes from

Nothing on the screen is hard-coded:

| On screen | Source |
| --- | --- |
| Time and date | the Jetson's clock and locale |
| Weather, high/low, air quality | `GET /api/mirror/ambient` → Open-Meteo, at the screen's location (from its public IP, or `?lat=&lon=` on the URL) |
| Greeting name, wardrobe categories and garments | `GET /api/mirror/screen-data` → the `WardrobeItem` table of the account linked to the screen |
| "Your week" | the `PlannedDay` table (Calendar in the app) |
| Today's look (idle) | the `Outfit` table for today, unless the phone pushes one |

A screen is linked to an account when a phone pairs with it: the app calls
`POST /api/mirror/link` with its login and the pairing token. Resetting pairing
on the screen unlinks it.

## Server configuration

| Variable | Needed for |
| --- | --- |
| `IKAWN_API_KEY` | iKawn live try-on |
| `DECART_API_KEY` | Decart live try-on |
| `TRYON_PROVIDER` | `ikawn` or `decart`: which one goes first (the other is the fallback) |
| `DECART_MODEL` | defaults to `lucy-vton-latest` |

With neither key, pairing and controls still work, and try-on reports "not configured".
| `MIRROR_SECRET` | stable pairing codes across restarts (`openssl rand -hex 32`) |

Run the backend as **one instance**. Pairing state lives in memory, and two
instances would each see half the sockets. On Render's free tier, the service
sleeps after inactivity. The screen keeps retrying, and its 25-second pings
normally keep the service awake, but expect a ~30 s delay after a long idle.

## Running it all locally

```bash
cd backend  && npm run dev                                   # :4000
cd frontend && npm run web                                   # :5173
open http://localhost:5173/screen                            # the "monitor"
open http://localhost:5173                                   # the phone → monitor icon
```

To use a real phone against your laptop, use the laptop's LAN IP instead of
`localhost`. Browsers only allow camera access on `localhost` or HTTPS, so the
**screen** page must be opened either on the laptop itself or over HTTPS.

## Files

| Path | What |
| --- | --- |
| `backend/src/mirror/protocol.ts` | message schemas (zod). This is the source of truth. |
| `backend/src/mirror/hub.ts` | the WebSocket relay |
| `backend/src/mirror/identity.ts` | screen IDs, pairing codes, phone tokens |
| `backend/src/routes/mirror.ts` | `/api/mirror/config`, `/status`, `/ikawn-session`, `/decart-token` |
| `frontend/screen.html`, `frontend/src/screen/` | the monitor page (plain React DOM) |
| `frontend/src/screen/providers/` | iKawn and Decart adapters behind one interface |
| `frontend/src/context/MirrorContext.tsx` | the phone's connection, pairing and reconnects |
| `frontend/src/screens/ScreenRemoteScreen.tsx` | the phone's remote UI |
| `frontend/src/mirror/protocol.ts` | the type copy of the protocol for the frontend |
| `mirror/jetson/` | Chrome (or Firefox) kiosk launcher, profile prefs and autostart |
