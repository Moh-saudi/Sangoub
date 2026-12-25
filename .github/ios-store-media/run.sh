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
# No keyboard introduction in the pictures.
xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences \
  DidShowContinuousPathIntroduction -bool true
xcrun simctl install "$device" "$app"
xcodebuild build-for-testing -quiet -project "$work/StoreMedia.xcodeproj" -scheme StoreMedia \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" || exit 1
xcrun simctl io "$device" recordVideo --codec h264 --force "$out/walk.mov" &
video=$!
TEST_RUNNER_MEDIA_FOLDER="$out" xcodebuild test-without-building -project "$work/StoreMedia.xcodeproj" -scheme StoreMedia \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" \
  -parallel-testing-enabled NO -test-timeouts-enabled YES \
  -maximum-test-execution-time-allowance 900 2>&1 |
  while IFS= read -r line; do
    case "$line" in
      SHOT* | *MEDIA* | *error:* | *"Test Case"* | *label:*) echo "$(date -u +%T) ${line:0:220}" ;;
    esac
  done
kill -INT "$video"
wait "$video"
which ffmpeg >/dev/null || brew install --quiet ffmpeg
# The size and frame rate Apple accepts for an app preview.
ffmpeg -loglevel error -y -i "$out/walk.mov" -vf "scale=886:1920:flags=lanczos,fps=30" \
  -c:v libx264 -crf 22 -preset fast -pix_fmt yuv420p "$out/walk.mp4" && rm "$out/walk.mov"
ls -la "$out"
