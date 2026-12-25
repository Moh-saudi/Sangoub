#!/bin/bash
# Usage: run.sh <simulator id> <Runner.app> <output folder>. Takes the App
# Store pictures and a video of the same walk through the app.
set -u
cd "$(dirname "$0")"
device=$1
app=$2
out=$3
work=$(mktemp -d)
mkdir -p "$out"
cp project.yml StoreMedia.swift "$work/"
(cd "$work" && xcodegen generate --quiet) || exit 1
xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged \
  --batteryLevel 100 --wifiBars 3 --cellularBars 4 --dataNetwork wifi
xcrun simctl install "$device" "$app"
xcodebuild build-for-testing -quiet -project "$work/StoreMedia.xcodeproj" -scheme StoreMedia \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" || exit 1
xcrun simctl io "$device" recordVideo --codec h264 --force "$out/walk.mov" &
video=$!
xcodebuild test-without-building -project "$work/StoreMedia.xcodeproj" -scheme StoreMedia \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" \
  -parallel-testing-enabled NO -test-timeouts-enabled YES \
  -maximum-test-execution-time-allowance 900 2>&1 |
  while IFS= read -r line; do
    case "$line" in
      SHOT*) xcrun simctl io "$device" screenshot "$out/${line#SHOT }.png" >/dev/null 2>&1; echo "$(date -u +%T) $line" ;;
      *MEDIA* | *error:* | *"Test Case"* | *label:*) echo "$(date -u +%T) ${line:0:220}" ;;
    esac
  done
kill -INT "$video"
wait "$video"
ls -la "$out"
