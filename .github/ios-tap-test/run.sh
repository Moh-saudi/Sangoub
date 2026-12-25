#!/bin/bash
# Usage: run.sh <simulator id> <Runner.app>. Sends notifications to the app on
# the simulator while TapTest taps them.
set -u
step() { echo "$(date -u +%T) $*"; }
cd "$(dirname "$0")"
device=$1
app=$2
work=$(mktemp -d)
cp project.yml TapTest.swift "$work/"
(cd "$work" && xcodegen generate --quiet) || exit 1
step "starting the simulator"
xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl install "$device" "$app"
step "building the tap test"
xcodebuild build-for-testing -quiet -project "$work/TapTest.xcodeproj" -scheme TapTest \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" || exit 1

check() { # <test> <title> <screen>
  (
    while true; do
      sleep 12
      n=$RANDOM$RANDOM
      printf '{"aps":{"alert":{"title":"%s","body":"%s"},"sound":"sangoub_chime.wav"},"gcm.message_id":"%s","type":"general","screen":"%s"}' \
        "$2" "$n" "$n" "$3" > "$work/push.apns"
      xcrun simctl push "$device" com.el7lm.sangoub "$work/push.apns" >/dev/null 2>&1
    done
  ) &
  local sender=$!
  step "$1"
  xcodebuild test-without-building -project "$work/TapTest.xcodeproj" -scheme TapTest \
    -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$work/dd" \
    -parallel-testing-enabled NO -test-timeouts-enabled YES \
    -maximum-test-execution-time-allowance 360 \
    -only-testing:"TapTest/TapTest/$1" 2>&1 | cut -c1-220 |
    grep --line-buffered -vE "^ *$|DVT|IDETest|Command line"
  local code=${PIPESTATUS[0]}
  kill "$sender"
  if [ $code -ne 0 ]; then
    echo "--- app log for $1"
    xcrun simctl spawn "$device" log show --last 4m --style compact \
      --predicate 'process == "Runner"' 2>/dev/null |
      grep -iE "flutter|notification|messag" | cut -c1-260 | tail -80
  fi
  return $code
}

failed=0
check testOffersFromBackground OFFERS-CHECK offers || failed=1
check testOffersFromClosed OFFERS-CHECK offers || failed=1
check testUpdateFromClosed UPDATE-CHECK app_update || failed=1
exit $failed
