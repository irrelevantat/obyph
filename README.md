<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo/mark-on-dark.svg" />
  <img src="docs/logo/mark-on-light.svg" alt="" width="96" />
</picture>

# obyph – serverless P2P babyphone

## 👉 [Open the app: irrelevantat.github.io/obyph](https://irrelevantat.github.io/obyph/)

A baby monitor that runs entirely in the browser. One device films the baby, the other one watches.
Video and audio flow **directly between the two devices** over WebRTC. There is no backend, no
account and no tracking: the app is a static site on GitHub Pages.

> [!WARNING]
> **AI-generated.** This project was designed and implemented with the help of AI (Anthropic's
> Claude). Review the code before you rely on it. This is an experimental proof of concept, not a
> certified medical or safety device.

**Status:** see [CHANGELOG.md](CHANGELOG.md).

## How it works

```mermaid
flowchart LR
  P[GitHub Pages<br/>static files] -.-> B & E
  B[Baby device<br/>camera + microphone] <== "video, audio, control (WebRTC, encrypted)" ==> E[Parent device<br/>picture, sound, alarm]
  B <-. "encrypted offers" .-> N[Public Nostr relays] <-. "encrypted offers" .-> E
  B & E -. "what is my public IP?" .-> S[Public STUN servers]
```

1. The baby device creates a random room and key and shows them as a QR code.
2. The parent device opens the link. The secret is in the URL fragment, which browsers never send
   to a server.
3. Both devices find each other through public Nostr relays, using
   [Trystero](https://github.com/dmotz/trystero). The connection offers are encrypted with the key.
4. A direct WebRTC connection is set up. Each device remembers ("pins") the other one and ignores
   everyone else from then on.

## How to use

1. **Baby device:** open [the site](https://irrelevantat.github.io/obyph/), choose "Beim Baby" and allow camera and microphone. It shows a
   QR code.
2. **Parent device:** scan the QR code with the normal camera app, or open the link on a computer.
   Tap "Alarm testen" once and check the volume, then tap "Verbinden".
3. Put the baby device on a charger, point it at the baby and tap "Bildschirm abdunkeln".

After a reload or restart, the app opens where the device was last time, and one tap on "Starten" or
"Verbinden" is enough. The parent device lists its past connections, the latest first. "Neues Babygerät
koppeln" adds another one and keeps the others. To let another parent device in, use "Kopplung und
Hinweis" on the start page of the baby device.

**iPhone as a Home Screen app:** links always open in Safari, which has separate storage. Copy the
pairing link and paste it into the Home Screen app instead.

**Alarms:** the app always warns when the signal is lost. The picture stays on the screen while everything
around it flashes. In "Einstellungen" you can also turn on alarms for noise and for motion. Drag the limit in the
history: it shows when an alarm would have gone off. Motion is measured on the parent device and needs a picture, so it does not work
with "Nur Ton". Shadows, fans and pets can trigger it, and a still picture says nothing about how the
baby is.

**A closer look:** enlarge the picture on the parent device with two fingers or a double tap, on a
computer with Ctrl and the mouse wheel or a double click. Drag it to see another part, and tap "Ganzes
Bild" to see everything again. The alarms do not depend on what is shown.

**A picture on its side:** "Um 90° drehen" in the settings under "Bild" rotates it. The parent device
remembers this for each baby device. The small window shows the picture without rotation.

**Dark room:** "Dunkles Zimmer" in the settings of the parent device brightens the picture and turns on a red night
light. "Technik" holds more experimental modes. [docs/NIGHT-MODE-TESTS.md](docs/NIGHT-MODE-TESTS.md) explains how to compare them.

**Other windows and tabs:** "Kleines Fenster öffnen" in the settings under "Bild" lets the picture float above everything
else, in browsers with picture-in-picture (Chrome, Edge, Safari on a Mac). Keep the page itself open.

**Without the same Wi-Fi, over Tailscale:** if both devices are in the same [Tailscale](https://tailscale.com/)
network, the app can connect through it. Chrome, Edge and Android need no setting. On **every iPhone, iPad and Mac
with Safari**, turn on "Tailscale" on the start page and allow the camera. The page then shows the Tailscale address of the
device, or says that it found none. Safari may ask for the camera again when you connect, also on the
parent device; nothing is recorded. If no address is found, choose an exit node in the Tailscale app on that
device instead.

The interface is German by default. The start page has a switch to English.

## Privacy model

- Media is never relayed through or stored on any server. There is deliberately no TURN server. If you connect over
  Tailscale, its own rules apply: without a direct path it uses its relay servers, which see only
  encrypted data.
- Nothing is recorded. The histories of noise and motion are numbers in memory and are gone when the
  monitoring ends.
- `localStorage` holds only UI settings and the pairing data. On the parent device these are up to eight past
  connections: room, key, identity of the baby device, its name if you gave one, and the times of the
  first and the last connection. **These keys give access to the baby's room.** "Bearbeiten" removes
  one connection, and "Kopplung löschen" on the start page removes all of them.
- The device identity key is kept in IndexedDB.
- No analytics, no external fonts, images or scripts. A strict Content Security Policy enforces it.
- [SECURITY.md](SECURITY.md) lists what GitHub, the Nostr relays and the STUN servers can see.

## Limitations

- **Keep both screens on and the page in the foreground.** iOS suspends the camera, WebRTC and audio
  when the screen locks or you switch apps.
- **A computer that goes to sleep raises no alarm.** The page can keep the screen on only while it is
  visible, so turn off automatic sleep before you use other tabs. In Chromium the loss alarm came
  about one second late at most in a hidden tab. Other browsers are untested.
- **The small window** is not offered on iPhone and iPad or in Firefox. It shows no alarm of its own,
  apart from the missing picture, and it is not tinted in the red theme. Firefox has its own floating
  window, which the app cannot control: after a loss it may keep showing the last picture.
- **No push notifications.** Alarms only work while the parent page is open.
- **No TURN means some networks do not work.** With strict NATs, some mobile networks and guest
  Wi-Fis no direct connection is possible. The same home Wi-Fi is the most reliable setup. Tailscale on
  both devices is a way around it. On Apple devices this is new and not yet confirmed on a real one,
  and Firefox is untested.
- Discovery depends on public Nostr relays run by volunteers. An established connection does not
  need them any more; a reconnection does.
- One baby device and one parent device per pairing, and one baby device at a time.

## Local development

Requires Node.js 22 or newer.

```bash
npm ci
npm run dev
```

| Script                                  | Purpose                        |
| --------------------------------------- | ------------------------------ |
| `npm run build` / `npm run preview`     | Production build, and serve it |
| `npm run typecheck` / `lint` / `format` | Static checks, formatting      |
| `npm test`                              | Unit tests (Vitest)            |
| `npm run test:e2e`                      | End-to-end tests (Playwright)  |

Camera access needs a secure context: `localhost` or HTTPS.

## Deploy your own fork

1. Fork the repository.
2. Open **Settings → Pages → Source** and choose **GitHub Actions**.
3. Change `APP_ID` in `src/config.ts` to your own `owner/repo/v1`.
4. Push to `main`. The workflow checks, builds and deploys the site.

If the deployment fails with "Branch main is not allowed to deploy", add `main` under **Settings →
Environments → github-pages → Deployment branches**.

## Documentation

[Concept](docs/CONCEPT.md) · [Design](docs/DESIGN.md) · [Decisions](docs/DECISIONS.md) · [Testing](docs/TESTING.md) ·
[Security](SECURITY.md) · [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE). The fonts Gabarito and Atkinson Hyperlegible Next are under the
[SIL Open Font License](public/licenses).
