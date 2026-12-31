# Testing

Automated: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`.

The e2e tests run the production build in Chromium with a fake camera, a fake microphone and an
in-memory Nostr relay. To use the real public relays instead:

```bash
E2E_REAL_RELAYS=1 npm run test:e2e
```

Real devices cannot be covered by automation. Each iteration below has a manual checklist. Unchecked
means **not verified yet**.

## Iteration 0: scaffold

- [ ] The GitHub Pages site loads and shows the placeholder.
- [ ] The browser console shows no CSP errors.

## Iteration 1: MVP

Automated: pairing, streaming, loss alarm after a closed and after a frozen baby page, reconnection
without new pairing, foreign devices, second parent tab, pairing reset, denied permissions, CSP.

Manual, with a baby iPhone (iOS 18.4+) and a desktop browser unless noted:

- [ ] Same Wi-Fi: scan the QR code, connect, see and hear the baby device within about 10 s.
- [ ] Parent on mobile data. Note the carrier and whether a connection is possible (no TURN).
- [ ] Parent on an iPhone in Safari, and as a Home Screen app (paste the link).
- [ ] Sound is audible on an iPhone parent, also with the ring switch on silent.
- [ ] The test alarm is loud enough in the next room.
- [ ] iPhone parent, in Safari and as a Home Screen app: the test alarm sounds before and after
      connecting, and the loss alarm sounds without a tap. Repeat after closing and reopening the app.
- [ ] Overnight run of 8 hours, baby iPhone on a charger. Note drop-outs, temperature, false alarms.
- [ ] Lock the baby iPhone: the parent raises the alarm. Unlock: it reconnects without a tap.
- [ ] Lock the parent iPhone: note what happens. Expected: no alarm while locked.
- [ ] Turn off Wi-Fi on the baby device for 1 minute, then on: alarm, then reconnection.
- [ ] The same on the parent device.
- [ ] Phone call or Siri on the baby iPhone: camera and microphone come back afterwards.
- [ ] Switch the camera while connected. The picture and the sound continue.
- [ ] Dim screen: the screen stays on, a tap wakes it.
- [ ] Parent in desktop Safari and Firefox: picture, sound and alarm work.

## Iteration 2: noise alarm

Automated: detection logic, alarm, pause, persistence, priority of the loss alarm.

Manual:

- [ ] Note the level in a quiet room and with a crying (or played) baby at 1 m and 3 m.
- [ ] With a threshold between both, the alarm fires for crying and stays quiet for 1 hour of silence.
- [ ] White noise or a fan in the room: a usable threshold still exists.
- [ ] Both alarms can be told apart with closed eyes.

## Motion alarm

Automated: detection logic (noise, light, small regions, frozen pictures, reset), alarm, pause,
persistence, priority, "Nur Ton" and a frozen picture. The e2e tests use a drawn room, not a real camera.

Manual:

- [ ] iPhone as parent: the value under "Bewegungsalarm" changes when something moves, also with "Bild
      aufhellen" turned on.
- [ ] iPhone as baby device in a dark room: no alarm in 1 hour with nobody in the picture, with
      a limit of 1 %. Note the highest value.
- [ ] Note the value for a moving hand, a turning baby and a sleeping baby at 1 m and 2 m.
- [ ] Turn a lamp, the red night light and each night mode on and off: no alarm.
- [ ] Switch the camera, change the quality, turn Wi-Fi off and on: no motion alarm.
- [ ] All three alarms can be told apart with closed eyes.
- [ ] iPhone as parent for 1 hour with the alarm on: note battery drain and temperature.
- [ ] Desktop Safari and Firefox as parent: the measurement works, also in a background tab.

## Iteration 3: video quality

Automated: all presets, reported values, persistence, reconnection, camera switch.

Manual:

- [ ] Each preset on the baby iPhone: note the reported resolution and frame rate.
- [ ] "Nur Ton" and back: the picture returns within a few seconds without touching the baby device.
- [ ] Compare battery drain and temperature of low, medium and high over 1 hour each.
- [ ] Parent on mobile data with "low": note the data use per hour.

## Iteration 4: night lab

Automated in Chromium: all modes alone and combined, camera switch, return of the parent. N4 is only
covered through its canvas fallback. **The worker path for Safari is untested.**

Manual: follow [NIGHT-MODE-TESTS.md](NIGHT-MODE-TESTS.md), and in addition:

- [ ] N4 on the iPhone: the app reports "Worker", the picture has the right orientation and colors.
- [ ] N4 on, then rotate the iPhone, then switch the camera: the picture continues.
- [ ] N4 on for 1 hour: no overheating, and the frame rate stays stable.
- [ ] N3 on an iPhone parent and in desktop Safari and Firefox.
- [ ] N5: the red screen appears within 2 s, a tap wakes the device, the parent notices it.

## New design

Automated: flow from the doors to the code and back to the last place, themes, test alarm
before connecting, layout on a phone and a desktop.

Manual:

- [ ] iPhone: "Nur Ton" keeps playing the sound.
- [ ] iPhone: the first tap on "Beim Baby" asks for the camera and shows the QR code.
- [ ] iPhone: the alarm limit can be dragged without scrolling the page.
- [ ] Red theme in a dark room: the state is readable from the other side of the bed.
- [ ] The QR code can be scanned in every theme.

## Small window (picture-in-picture)

Automated: what the window shows (picture, brightened picture, card), loss and reconnection, "Nur
Ton", closing, stop, pause and mute, refusal, missing API. The headless browser runs the real API but
draws no window and never hides a page.

Measured once by hand with Chromium 159 on Linux, in a real hidden tab, without the switches that
Playwright uses against throttling, with a silent microphone, after 6.5 minutes in the background and
an alarm limit of 10 s:

| Hidden tab           | Timers       | Alarm after a frozen baby page | Siren repeats every |
| -------------------- | ------------ | ------------------------------ | ------------------- |
| Without small window | every 1 s    | 10.5 s                         | 1.5 s               |
| With small window    | every 0.25 s | 9.9 s                          | 1.5 s               |

Without the window, no frame callbacks ran in the hidden tab. With it they ran at the full rate, also
for the brightened picture. The container has no loudspeaker, so the siren was only seen, not heard.

Manual:

- [ ] Chrome or Edge on Windows and macOS: open the window, switch to another tab, then to another
      app in full screen. The picture keeps moving, also brightened.
- [ ] The same with the browser minimized, and for 1 hour with energy saver on.
- [ ] Turn off the baby device meanwhile: the window turns red within 5 s, the siren is audible.
- [ ] The window's own buttons ("close", "back to tab") and the media keys: the sound goes on.
- [ ] Note whether the computer goes to sleep while only the window is visible.
- [ ] Safari on macOS: window, brightened picture, card, and the alarm from a hidden tab.
- [ ] Android: open the window, switch to another app. Note whether picture, sound and alarm go on.
- [ ] iPhone, iPad and Firefox: there is no "Kleines Fenster öffnen".

## Iteration 5: polish

Automated: language switch, manifest, connection quality, retry, pasted link, alarm focus, reduced
motion.

Manual:

- [ ] iPhone: "Add to Home Screen" shows the icon and name, and starts without browser bars.
- [ ] As a Home Screen app: camera permission, pairing by pasted link, wake lock.
- [ ] VoiceOver: the alarm is announced, and its button is reachable at once.
- [ ] The connection indicator gets worse when you walk away from the router.
- [ ] English texts read well on all screens.

## Zoom

Automated in Chromium with real touch, mouse, wheel and key events: pinch, drag and double tap,
buttons, focus and announcements, upright pictures, a turned phone, reconnection and
other qualities, brightened picture and comparison, reduced motion. Safari's own pinch events are only
imitated. **The gestures have never run on a real iPhone.**

Manual, with an iPhone as the parent device unless noted:

- [ ] Pinch: the spot between the fingers stays there. The page keeps its size, no video player opens.
- [ ] Lift one finger after a pinch: the other one moves the picture on, without a jump.
- [ ] A swipe over the open settings scrolls only them. The picture stays in place.
- [ ] Enlarged, swipe from the left and right edge of the screen: the picture moves, and Safari does
      not go back a page. The same as a Home Screen app.
- [ ] Double tap: the tapped spot comes closer. Another double tap shows everything.
- [ ] Turn the phone while enlarged: the same spot stays in view, and the settings can still be scrolled.
- [ ] Turn the baby iPhone upright: an enlarged picture never shows more black than before.
- [ ] The same with a brightened picture, with the comparison and in the red theme. It stays smooth.
- [ ] An alarm shows the whole picture, also if it was enlarged before.
- [ ] VoiceOver: "Ganzes Bild" is read out, and so is the new factor.
- [ ] Safari on a Mac: pinch and scroll on the trackpad. Firefox: pinch, Ctrl and wheel, double click.

## Version 2: the picture stays

Automated: the same `<video>` node before, during and after an alarm and in the settings, nothing on
top of it but the live status, live status in all states, last sound and movement, both limit strips by
touch, mouse and keyboard, conversion of old settings and pairings, list of connections.

Manual, with an iPhone as the parent device unless noted, in Safari and as a Home Screen app:

- [ ] Noise and motion alarm: the picture keeps moving, and the baby can be heard between the tones.
- [ ] Loss alarm: the picture returns by itself while the alarm still sounds.
- [ ] Open and close the settings ten times: picture and sound never stop.
- [ ] Turn the phone on its side and back: on the main screen, in the settings and during an alarm.
      Nothing is hidden behind the camera cutout or the browser bars.
- [ ] Drag both limits without scrolling the page or going back a page.
- [ ] One tap in the list connects again after a drop, a reload, a closed browser, and the next evening.
- [ ] Update from version 1: the pairing is in the list as „Früher verbunden“ and connects.
- [ ] Two baby devices: switch between them through the list.
- [ ] Overnight run: note battery drain and temperature, because motion is now always measured.

### Version 2.1: the fresher, the bigger

Automated: both age limits to the millisecond, the change of size without a new event, the fixed order,
the words in German and English, no overlap with „Ganzes Bild“ or the reason on an empty stage at 360,
375, 393 and 734px width.

Manual, with an iPhone as the parent device, upright and on its side:

- [ ] From across the bed, a movement a few seconds ago is noticed before „Kein Geräusch seit …“.
- [ ] After 2 minutes without a new event the line gets smaller, after 30 minutes also dimmer. The dim
      line is still readable in the night, day and red theme.
- [ ] Enlarge the picture while both lines are fresh: „Ganzes Bild“ is free and easy to hit.
- [ ] Turn off the baby device right after a sound and a movement, then end the alarm: the reason and
      „Jetzt neu verbinden“ are visible without scrolling, and nothing covers them. On its side, the
      facts stand to the left of them, clear of the camera cutout.

## Tailscale

Automated: the switch, its result, and that neither a missing Tailscale nor a denied camera stops the
connection. What Safari does with the network cannot be automated.

Manual, both devices in the same tailnet, one on mobile data and one on Wi-Fi:

- [ ] iPhone: turning on "Tailscale" on the start page shows the address that the Tailscale app shows.
- [ ] The same in the Home Screen app, and in Safari on a Mac.
- [ ] With Tailscale turned off, it says that Tailscale is not reachable.
- [ ] Baby iPhone and parent iPhone, both with the switch: they connect. Without the switch: note what happens.
- [ ] Baby iPhone with the switch, parent on Android or in Chrome on a computer: they connect.
- [ ] Baby on Android, parent iPhone with the switch: they connect.
- [ ] The parent iPhone still plays the sound of the baby and the alarm loudly after the question for the camera.
- [ ] Turn off Wi-Fi on the baby iPhone, so that it changes to mobile data: alarm, then reconnection.
