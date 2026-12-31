# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Changed

- **The picture never leaves the screen.** The main screen of the parent device shows only the picture,
  the live status, the last sound and the last movement. Everything else is behind "Einstellungen",
  next to the picture.
- The fresher the last sound or movement is, the bigger it is shown: large up to 2 minutes, normal up to
  30 minutes, small and dim after that. "Letztes" and "Letzte" are gone from the wording.
- An alarm flashes around the picture instead of covering it, and leaves pauses in which the baby can be
  heard.
- A live status in green, orange or red replaces "Letztes Signal vor 1 Sekunde". A frozen picture now
  counts as no picture, also while the connection works.
- The limits for noise and motion are set on a history of up to 30 minutes, which shows when an alarm would have
  gone off. This replaces the three sensitivities; the stored one is converted.
- "Kopplung löschen" on the start page removes all connections of the device.
- New design for all screens: four states with their own shape, color and word, night, day and red
  themes, new wording, fonts and icon. See [docs/DESIGN.md](docs/DESIGN.md).
- New flow: the baby door leads straight to the QR code, a paired device opens where it was last time,
  and the alarm can be tested before connecting.
- Brightening the picture and the red night light moved from the night lab to "Dunkles Zimmer". The
  brightening is limited to 8×. The other night modes are under "Technik".
- The comparison under "Technik" is cut in the middle of what is shown, so it also works in an enlarged picture.

### Fixed

- The alarm and the test alarm could be silent in the Home Screen app on iOS. They now play through an
  audio element, like the sound of the baby, instead of Web Audio alone.

### Added

- "Tailscale" on the start page, on iPhone, iPad and in Safari on a Mac: connects devices in the same
  Tailscale network without the same Wi-Fi. It is off by default and shows the address it found. Other
  browsers need no setting. Not yet confirmed on a real Apple device.
- Past connections: the parent device lists up to eight baby devices and connects again with one tap,
  without the QR code. They can be named and removed. An existing pairing is in the list after the update.
- Motion alarm on the parent device with a limit, minimum duration, a live measurement and its own
  sound, shape and color. It is off by default and says so when it cannot work without a picture.
- The picture can float in a small window above other windows and tabs (picture-in-picture), in
  desktop browsers and on Android where the browser supports it. Without a signal it shows a card
  instead of the last picture.
- The parent's sound starts again when media keys or browser controls pause or mute it.
- The picture can be enlarged up to 4× and moved on the parent device: with two fingers, a double tap,
  the mouse, a trackpad or the keyboard.
- The picture can be rotated in steps of 90° on the parent device, under "Einstellungen", "Bild". Each
  connection remembers its own rotation.
- Iteration 5: Home Screen app with icons, English translation, connection quality indicator, outage
  time with a retry button, focus handling and reduced motion support for alarms.
- Iteration 4: night lab with five independent test modes (camera exposure, low frame rate, filter on
  the parent device, filter on the baby device, red night light) and a test protocol.
- Iteration 3: video quality presets, chosen on the parent device; the baby device reports what it
  applied.
- Iteration 2: noise alarm with threshold, minimum duration and its own sound and colors.
- Iteration 1 (MVP): pairing by QR code or link, device pinning, live video and sound, heartbeat,
  connection-loss alarm, wake lock, dim screen, camera switch, automatic reconnection, pairing reset.
- Iteration 0: project scaffold, CI and GitHub Pages workflow, documentation, placeholder page.
