# Concept

This is a copy of sections 1–6 of the implementation prompt the project was built from. It is the
source of truth for product and technology decisions. Deviations are recorded in
[DECISIONS.md](DECISIONS.md).

## 1. Product in one paragraph

A baby monitor that runs entirely in the browser. One device (the **baby device**, usually an iPhone) streams video and audio to one **parent device** (usually a desktop browser, sometimes an iPhone). The two devices pair once by QR code. After that, media flows **directly peer-to-peer over WebRTC**. The app is a static site on **GitHub Pages**, with no backend of our own.

## 2. Hard constraints (non-negotiable)

1. **Static hosting only:** GitHub Pages. No server, no serverless functions, no database, no accounts.
2. **Zero cost:** no paid services, no API keys, no sign-ups with third parties.
3. **Media is P2P only:** video and audio must never be relayed through third-party servers. **No TURN server.** Do not set `turnConfig`. Only the public STUN defaults that ship with the library are allowed.
4. **No runtime CDN:** every dependency is installed via npm (lockfile committed), bundled by Vite and served from our own origin.
5. **No tracking:** no analytics, no telemetry, no external fonts or images.
6. **No recording:** nothing about media is stored or uploaded. Only the pairing data and UI settings live in `localStorage`.
7. **Secrets only in the URL fragment (`#…`)**, so they never reach GitHub's servers. Never log secrets to the console.
8. **Strict Content Security Policy** in the production build (see §6).
9. Public repo: it must contain no secrets, tokens or personal data.

## 3. Fixed technical decisions

| Area | Decision |
|---|---|
| Language | TypeScript, `strict: true` |
| Build | Vite. Use `base: './'` so the build works under any Pages sub-path. |
| UI | No framework. Plain DOM and CSS, a few small modules. |
| Signaling | **Trystero** with its default **Nostr** strategy (package `trystero`). Pin an exact version (latest stable at implementation time, e.g. `0.27.x`). No relay configuration needed. |
| QR code | npm package `qrcode`, rendered to canvas. No in-app scanner needed: the parent scans with the phone's normal camera app, or opens the link on desktop. |
| Deployment | GitHub Actions workflow: build, then `actions/upload-pages-artifact` + `actions/deploy-pages` on every push to `main`. |
| Home Screen | Web App Manifest only (name, icons, `display: standalone`, theme colors). **No service worker.** |
| Tests | `tsc --noEmit`, ESLint + Prettier, unit tests (Vitest) for pure logic, **Playwright** e2e on Chromium with `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`. |
| UI language | German. Keep all strings in one module (`src/i18n.ts`) so English can be added later. |
| Repo language | English (README, code, comments, commits). |
| License | MIT |

### Trystero notes (important)

Trystero's API **changed substantially between versions**: listener names, and whether `makeAction` returns a tuple or an object. **Read the installed type definitions in `node_modules/@trystero-p2p/core/dist/types.d.mts` (or equivalent) before you write code.** Do not rely on old blog posts. Behaviour verified for v0.27.0:

- `joinRoom({ appId, password, maxUsers }, roomId)`. A `password` makes Trystero encrypt the signaling offers (AES-GCM, key derived via PBKDF2) before they reach any relay.
- `room.addStream(stream, { target })` only reaches peers that are connected **at call time**. Re-add the stream in `room.onPeerJoin(({ peerId }) => …)` with `target: peerId`.
- `room.onPeerStream((stream, { peerId, userId }) => …)`, `room.onPeerJoin`, `room.onPeerLeave`, `room.onError(err => err.code)`. Error codes include `peer-connect-failed` and `decrypt-failed`.
- `room.makeAction(name)` returns `{ send(data, { target }), onMessage(handler) }`.
- `room.getPeers()` exposes each peer's `RTCPeerConnection` (use it for `RTCRtpSender.setParameters`).
- `room.replaceTrack(oldTrack, newTrack, { target })` swaps camera or processed tracks.
- Every device has a persistent cryptographic identity (`userId`, an ECDSA key pair stored locally), checked against the DTLS fingerprint. Use `userId` for **device pinning** (§6).
- The default STUN servers are Google and Cloudflare. Keep them. Never add TURN.

## 4. Target platforms

- **Baby device (primary target):** iPhone, Safari, **iOS 18.4 or newer**, ideally launched as a Home Screen web app. Always on a charger, page in the foreground.
- **Parent device:** current desktop Chrome, Safari or Firefox (primary). Sometimes an iPhone with Safari on iOS 18.4+.
- **Known platform limit:** iOS suspends WebRTC and Web Audio when the screen locks or the page goes to the background. Without a server there are no push notifications. The UI must tell users plainly to keep both screens on and the page in the foreground. Use the Screen Wake Lock API on both devices and re-acquire it on `visibilitychange`.

## 5. Architecture

Suggested module layout (adjust if you find something better, and record why in `docs/DECISIONS.md`):

```
src/
  main.ts            # routing between screens: home / baby / parent
  config.ts          # APP_ID, defaults, thresholds, protocol version
  i18n.ts            # all UI strings (de)
  storage.ts         # typed localStorage wrapper
  pairing.ts         # key generation, link build/parse, pinning
  room.ts            # Trystero wrapper, typed control channel
  protocol.ts        # message types + runtime validation
  media/capture.ts   # getUserMedia, constraints, camera switch
  media/quality.ts   # quality presets (iteration 3)
  media/night/…      # night-mode test modes (iteration 4)
  wakelock.ts
  alarm.ts           # sound/vibration/visual alarm
  ui/baby.ts, ui/parent.ts, ui/home.ts, ui/components.ts
```

**Control protocol:** one Trystero action, e.g. `ctl`, carrying typed JSON messages `{ v: 1, type, ... }`. Validate every incoming message at runtime and drop unknown or malformed ones. Messages:

- `hb` (baby to parent, 1 Hz): heartbeat, including the current audio `level` (0–100).
- `caps` (baby to parent): camera capabilities (`getCapabilities()`) and current settings (`getSettings()`).
- `setQuality` (parent to baby), `setNight` (parent to baby), `setLight` (parent to baby): settings changes.
- `ack` / `state` (baby to parent): what was actually applied.

## 6. Pairing and security spec

- On first start the baby device creates a `roomId` (≥128-bit) and a `key` (≥192-bit) with `crypto.getRandomValues`, encodes both as base64url and stores them.
- Pairing link: `${location.origin}${location.pathname}#pair=v1.<roomId>.<key>`, shown as a QR code, with "copy link" and `navigator.share` buttons.
- The parent opens the link. The app parses the fragment, stores the pairing data, then **removes the fragment** with `history.replaceState`.
- `APP_ID` is a single constant in `config.ts` (e.g. `"<owner>/<repo>/v1"`). Both devices call `joinRoom({ appId: APP_ID, password: key, maxUsers: 2 }, roomId)`.
- **Device pinning:** on the first successful connection each side stores the other side's `userId`. Afterwards it ignores every peer with a different `userId`: the baby sends no stream and accepts no control messages from it, and the parent ignores foreign streams. Use Trystero's ban or roles feature as well if the installed version supports it cleanly.
- **Reset pairing** (on both devices): new `roomId` and `key`, pin cleared, explanation shown.
- Show the QR code only while not yet paired, or on explicit request. Show a warning: "The link is the key: anyone who has it can watch until a device is pinned."
- Production CSP via `<meta http-equiv="Content-Security-Policy">`:
  `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; connect-src 'self' wss:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'`
  Make sure the Vite production build emits **no inline scripts or styles**. Add `<meta name="referrer" content="no-referrer">`.
- Write `SECURITY.md`: threat model, and what each third party can see. GitHub: page requests and IP. Nostr relays: IP, timing, encrypted offers, never media. STUN servers: public IP. Explain how to report issues.
