# ZORA Mirror — phone-controlled try-on screen

The monitor shows a fullscreen web page (`/screen`). Your phone pairs with it and
controls it: wake it, put a wardrobe piece on the person standing in front of
it, describe a look, push today's outfit, grab a snapshot. The try-on itself is
Decart's realtime `lucy-vton` model, streamed over WebRTC.

```
 Phone (ZORA app → Screen)                   Monitor (Firefox kiosk, /screen)
        │  command  ▲ state/reply                 ▲ command   │ state/reply
        ▼           │                             │           ▼
      ┌──────────────────── backend  /ws/mirror ────────────────────┐
      │ pairing codes · relays commands · caches screen state       │
      │ POST /api/mirror/decart-token → short-lived Decart token    │
      └─────────────────────────────────────────────────────────────┘
                                                  │
                     webcam ──► Decart realtime (WebRTC) ──► dressed video on the monitor
```

The Jetson does no inference: it runs Firefox, the webcam and the page.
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
| Describe a look | live try-on from text, e.g. "a red leather jacket" |
| Photo | live try-on from a garment photo on the phone |
| Clear | back to the plain mirror; ends the paid Decart session |
| Show today's look | outfit card on the idle screen |
| Snapshot | the current frame, sent back to the phone |

**Billing guard.** A Decart session costs money per generated second. The
screen closes it after 3 minutes without a command (`?autostop=` minutes), and
turns the camera off after 10 idle minutes (`?sleep=`).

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

It also keeps the monitor from blanking and relaunches Firefox if it exits.
Use another URL or name with
`MIRROR_URL=… MIRROR_NAME="Hall mirror" ./start-mirror.sh`.

Turn on automatic login (Settings → Users) so the mirror returns after a power cut.

> The profile auto-grants camera access to **any** page it opens. It only ever
> opens the mirror page; don't use it for browsing.

### Page options

Append these to the `/screen` URL:

| Param | Default | Meaning |
| --- | --- | --- |
| `api` | build's `VITE_API_URL` | backend URL, e.g. a laptop on the LAN |
| `app` | this origin | app URL that the QR code points to |
| `name` | `ZORA Mirror` | name the phone shows |
| `autostop` | `3` | minutes before an unattended try-on session closes |
| `sleep` | `10` | minutes before the idle camera turns off |
| `fast` | off | `1` = Decart fast mode (lower latency, 2× price) |
| `lat`, `lon`, `city` | Patiala | idle-screen weather |

Keys: `M` mirror · `I` idle · `F` fullscreen · `R` `R` reset pairing.

### Firefox notes

The page asks Decart for **VP8** when it runs in Firefox. Firefox's H.264 relies
on the OpenH264 plugin, which is unreliable on ARM Linux. VP8 is built in.

## Server configuration

| Variable | Needed for |
| --- | --- |
| `DECART_API_KEY` | live try-on. Without it, pairing and controls still work, and try-on reports "not configured". |
| `DECART_MODEL` | defaults to `lucy-vton-latest` |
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
| `backend/src/routes/mirror.ts` | `/api/mirror/config`, `/status`, `/decart-token` |
| `frontend/screen.html`, `frontend/src/screen/` | the monitor page (plain React DOM) |
| `frontend/src/context/MirrorContext.tsx` | the phone's connection, pairing and reconnects |
| `frontend/src/screens/ScreenRemoteScreen.tsx` | the phone's remote UI |
| `frontend/src/mirror/protocol.ts` | the type copy of the protocol for the frontend |
| `mirror/jetson/` | Firefox kiosk launcher, profile prefs and autostart |
