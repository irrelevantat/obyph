# Testing the native app

Simulators and CI prove nothing about the camera, the lock screen, picture in picture or running in the
background. Those need real devices. Results belong into the tables here, with device, system version and
date. An empty result means: not tested.

## Automatic tests

```sh
npm ci
swift test --package-path apple/ObyphCore          # also runs on Linux
swift build --package-path apple/Interop
INTEROP_PROGRAM="$(swift build --package-path apple/Interop --show-bin-path)/interop-native" \
  npx playwright test -c playwright.interop.config.ts --trace off
```

- `ObyphCore` is compared with vectors that `apple/tools/generate-vectors.mjs` makes with the installed
  Trystero and the code of the web app. CI makes them again in every run, so an update that changes the
  protocol fails there.
- The interop test connects a native program with the web app in Chromium through a local Nostr relay, in
  both roles: pairing, video, sound, `ctl`, changing the camera, reconnecting, foreign devices.
- `interop-native` uses the WebRTC framework and needs a Mac. On Linux, `interop-bridge` runs the same
  Swift signaling with the WebRTC of a browser.

## Phase 0: the probe app

`Probe` is a tool for measuring, not the app. It is a parent device without comfort and a camera test. It
writes a log without secrets, which survives the end of the app and can be shared from the tab
"Protokoll".

### Installing

1. Open `apple/Obyph.xcodeproj` in Xcode 26 or later.
2. Target Probe → Signing & Capabilities: choose your team. A free Apple ID is enough. If the bundle ID
   is taken, change it.
3. Choose the device and run. The scheme uses the Release configuration, because the filter on the CPU is
   far too slow without optimization.
4. iPhone and iPad: allow developer mode, and trust the certificate under Settings → General → VPN &
   Device Management. With a free Apple ID the app runs for 7 days.
5. **Then stop the app in Xcode and open it from the Home Screen.** With a debugger attached, iOS does not
   suspend apps, and every background test would pass.

The baby device is the web app on any second device. Pair it: open the web app there as baby device, then
scan the code in the probe or paste the link. Allow notifications, alarms and the local network. A device
can be paired with one parent only, so delete an old pairing on the baby device first.

### A. Locked parent iPhone

For each test: start the monitoring, wait for "Überwacht", lock the iPhone, silent switch on. Leave the
device alone and share the log afterwards.

| #   | Do this                                                                                     | Expected                                                                       | Result |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------ |
| A1  | 30 minutes locked, without the charger                                                      | Sound goes on. The log has a line every 30 s and no "the app was suspended"    |        |
| A2  | Then turn off Wi-Fi on the **baby** device                                                  | Siren after 15 s at the latest, despite the silent switch, plus notification   |        |
| A3  | Turn it on again, wait for "Überwacht", then turn off the router or the Wi-Fi of the iPhone | Same as A2                                                                     |        |
| A4  | Switch off the alarm on the lock screen: hold the notification, "Alarm ausschalten"         | Siren ends                                                                     |        |
| A5  | Unlock, "Absturz auslösen", lock at once                                                    | Notification with siren after about 20 s, alarm of the system after about 45 s |        |
| A6  | Swipe the app away in the app switcher, lock                                                | Same as A5                                                                     |        |
| A7  | A5 again with a Focus such as Sleep                                                         | Which of the two gets through?                                                 |        |
| A8  | Call the iPhone, let it ring, take the call for a minute, hang up                           | What does the log say? Is the sound back by itself?                            |        |
| A9  | Ask Siri something, set a timer and let it ring, connect and disconnect headphones          | Sound is back each time                                                        |        |
| A10 | Start music in another app, once with "Ton neben anderen Apps erlauben" on and once off     | On: both play. Off: which one wins?                                            |        |
| A11 | "Überwachung beenden", wait 2 minutes                                                       | No alarm of any kind                                                           |        |
| A12 | One night, 8 hours, with the charger                                                        | As A1                                                                          |        |

A5 to A7 decide between the notification and AlarmKit, which needs iOS 26. On iOS 18 there is only the
notification.

### B. Picture in picture

| #   | Do this                                                                           | Expected                                                                    | Result |
| --- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------ |
| B1  | iPhone: start the monitoring, wait for the picture, swipe to the Home Screen      | The window opens by itself and keeps moving                                 |        |
| B2  | Use another app for 5 minutes                                                     | Moving. The log shows `decoded` well above 0, the decoder and `Metal`       |        |
| B3  | "Nachtfilter" on, then B2 again                                                   | Brighter picture. Below 30 ms per picture in the log                        |        |
| B4  | Turn off Wi-Fi on the baby device while the window is open                        | After 4 s at most a card, then "Kein Signal" with siren. No old picture     |        |
| B5  | Open the window, lock for 5 minutes, unlock                                       | Sound all the time, then a live picture again                               |        |
| B6  | iPad: B1 to B4                                                                    | Same                                                                        |        |
| B7  | Mac: open the window, change to an app in full screen, move and resize the window | Does it stay above the full screen app? Can it be moved and resized freely? |        |

### C. Long exposure

In the tab "Kamera", in a dark room, with the device standing still. Takes about two minutes per device.

| #   | Do this                                                           | Expected                                              | Result |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------- | ------ |
| C1  | iPhone or iPad that will watch the baby                           | Long exposure clearly brighter than "Automatik"       |        |
| C2  | The same place and light, web app with N1 at its longest exposure | Compare with C1 by eye                                |        |
| C3  | Mac                                                               | Only "Automatik" and low frame rates, see decision 56 |        |

## For the finished app

Not possible yet. These cases have to pass before a release.

| Case                                                                                           | Result |
| ---------------------------------------------------------------------------------------------- | ------ |
| 8 hours with a locked parent iPhone                                                            |        |
| Wi-Fi fails while the parent is locked: alarm within the chosen time plus 5 s                  |        |
| App ended by the system: the dead man's switch goes off                                        |        |
| Call on the parent device, call on the baby device                                             |        |
| Silent switch on, Focus on                                                                     |        |
| Picture in picture above other apps, then the connection breaks                                |        |
| Dark room: comparison with the web app on the same device                                      |        |
| Baby iPhone gets locked: sound goes on, parent shows "Nur Ton", camera is back after unlocking |        |
| Mac: lid closed, display off, power cable pulled                                               |        |
| Restarted and still locked iPhone, network changes, reconnects without unlocking a second time |        |
