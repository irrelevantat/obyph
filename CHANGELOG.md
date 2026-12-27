# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Changed

- New design for all screens: four states with their own shape, color and word, night, day and red
  themes, new wording, fonts and icon. See [docs/DESIGN.md](docs/DESIGN.md).
- New flow: the baby door leads straight to the QR code, a paired device opens where it was last time,
  and the alarm can be tested before connecting.
- The alarm limit is set in a chart of the last 30 minutes of loudness, which replaces the level meter.
- Brightening the picture and the red night light moved from the night lab to "Dunkles Zimmer". The
  brightening is limited to 8×. The other night modes are under "Technik".
- The label on the picture is at the top left, because its buttons are at the bottom. The comparison
  under "Technik" is cut in the middle of what is shown, so it also works in an enlarged picture.

### Added

- Native app for iPhone, iPad and Mac, phase 0 (feasibility): Trystero's signaling in Swift, tested against
  the web app, its own audio engine, and a probe app for tests on real devices. See
  [docs/TESTING-APPLE.md](docs/TESTING-APPLE.md). There is no usable app yet.
- Motion alarm on the parent device with sensitivity, minimum duration, a live measurement and its own
  sound, shape and color. It is off by default and says so when it cannot work without a picture.
- The picture can float in a small window above other windows and tabs (picture-in-picture), in
  desktop browsers and on Android where the browser supports it. Without a signal it shows a card
  instead of the last picture.
- The parent's sound starts again when media keys or browser controls pause or mute it.
- The picture can be enlarged up to 4× and moved on the parent device: with two fingers, a double tap,
  the mouse, a trackpad, the keyboard or the buttons on the picture.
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
