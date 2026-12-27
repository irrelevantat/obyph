#!/bin/bash
# Starts the probe in an iPhone simulator, lets it monitor for a while and checks that it still runs.
set -euo pipefail
cd "$(dirname "$0")/../.."
app=at.irrelevant.obyph.probe

device=$(xcrun simctl list devices available --json |
  node -e 'const all = JSON.parse(require("fs").readFileSync(0)).devices
    console.log(Object.values(all).flat().filter((d) => d.name.startsWith("iPhone")).at(-1).udid)')
xcodebuild -project apple/Obyph.xcodeproj -scheme Probe -configuration Release -quiet \
  -destination "id=$device" -derivedDataPath build CODE_SIGN_IDENTITY=- build
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" build/Build/Products/Release-iphonesimulator/Probe.app
pid=$(SIMCTL_CHILD_PROBE_AUTOSTART=1 xcrun simctl launch "$device" "$app" | awk '{ print $2 }')
sleep 45

log="$(xcrun simctl get_app_container "$device" "$app" data)/Documents/probe.log"
cat "$log"
if ! kill -0 "$pid"; then
  echo "The probe has crashed."
  find ~/Library/Logs/DiagnosticReports -name 'Probe*' -exec head -c 6000 {} \;
  exit 1
fi
grep -q "sound output: läuft" "$log"
