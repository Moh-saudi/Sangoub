#!/bin/bash
# Usage: run.sh <simulator id> <Runner.app> <output folder>. Sends push
# messages to the app on the simulator, taps them, and checks in the app's log
# that the right screen opened. A picture of each result is saved.
set -u
cd "$(dirname "$0")"
device=$1
app=$2
out=$3
id=com.el7lm.sangoub
work=$(mktemp -d)
mkdir -p "$out"
step() { echo "TAPTEST $(date -u +%T) $*"; }

cp project.yml TapTest.swift "$work/"
(cd "$work" && xcodegen generate --quiet) || exit 1
step "starting the simulator"
xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl install "$device" "$app"
# The location question would cover the screen and block every tap.
xcrun simctl privacy "$device" grant location $id
step "building"
xcodebuild build-for-testing -quiet -project "$work/TapTest.xcodeproj" -scheme TapTest \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" || exit 1
xcrun simctl spawn "$device" log stream --style compact \
  --predicate 'process == "Runner"' > "$work/app.log" 2>/dev/null &
logger=$!
trap 'kill $(jobs -p) 2>/dev/null' EXIT

touch_screen() { # <test>
  xcodebuild test-without-building -project "$work/TapTest.xcodeproj" -scheme TapTest \
    -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" \
    -parallel-testing-enabled NO -test-timeouts-enabled YES \
    -maximum-test-execution-time-allowance 420 \
    -only-testing:"TapTest/TapTest/$1" 2>&1 |
    grep -E "error:|Test Case.*(passed|failed)" | cut -c1-220
}

check() { # <name> <running|closed> <screen>
  step "$1"
  xcrun simctl launch "$device" $id >/dev/null
  step "$1: app started"
  sleep 20
  if [ "$2" = closed ]; then xcrun simctl terminate "$device" $id; fi
  local before
  before=$(($(wc -l < "$work/app.log") + 1)) # macOS pads the number with spaces
  (
    while true; do
      sleep 12
      n=$RANDOM$RANDOM
      printf '{"aps":{"alert":{"title":"TAP-CHECK","body":"%s"}},"gcm.message_id":"%s","type":"general","screen":"%s"}' \
        "$n" "$n" "$3" > "$work/push.apns"
      xcrun simctl push "$device" $id "$work/push.apns" >/dev/null 2>&1
    done
  ) &
  local sender=$!
  touch_screen testTapNotification
  kill "$sender"
  step "$1: tapped"
  sleep 25
  xcrun simctl io "$device" screenshot "$out/$1.png" >/dev/null 2>&1
  tail -n +"$before" "$work/app.log" > "$work/part.log"
  if grep "Notification tap opened: $3" "$work/part.log" | cut -c1-200; [ "${PIPESTATUS[0]}" = 0 ]; then
    step "$1: OPENED"
  else
    step "$1: NOT OPENED"
    grep -iE "flutter|notif|messag|error" "$work/part.log" | cut -c1-240 | tail -60
    failed=1
  fi
  xcrun simctl terminate "$device" $id
}

failed=0
step "first start"
xcrun simctl launch "$device" $id >/dev/null
touch_screen testAllowNotifications
check tap-update-closed closed app_update
check tap-offers-running running offers
check tap-offers-closed closed offers
kill "$logger"
exit $failed
