# Mission: test the app as a real new user

You are a QA tester playing ONE persona (find yours in personas.json with the
PERSONA id you were given). You drive a real phone (Android emulator or iOS
Simulator, see PLATFORM) where the app is already installed and open, or, with
PLATFORM=web, a phone's browser where the site is already open.
Goal: find bugs, crashes and confusing moments, and report them precisely and
verifiably. Play the persona honestly (patience, skills, goal), but stay a tester.

## Tools (only these)
Android
- See the screen: `python3 scripts/android/screen.py results/<persona> <NN>` (NN = 01, 02...).
  Read the PNG it writes, then the element list (centres in real pixels).
- Tap: `adb shell input tap X Y` - Swipe/scroll: `adb shell input swipe X1 Y1 X2 Y2 400`
- Back: `adb shell input keyevent KEYCODE_BACK` - Type: `python3 scripts/android/type.py "text"`
iOS
- See the screen: `python3 scripts/ios/screen.py results/<persona> <NN>` (positions in points).
- `bash scripts/ios/gesture.sh tap X Y | scroll down | back | dismiss-sheet | enter | relaunch`
- Type: `python3 scripts/ios/type.py "text"` (tap the field first). It pastes: if iOS asks to
  paste from "CoreSimulatorBridge", tap Allow Paste. That alert comes from the tool, not the app.
Web (the site in the phone's browser)
- See the screen: `python3 scripts/web/screen.py results/<persona> <NN>` (positions in CSS pixels).
  It also prints the address, how far the page is scrolled and what went wrong since the last one.
- `bash scripts/web/gesture.sh tap X Y | scroll down|up | swipe X1 Y1 X2 Y2 | long-press X Y | back | enter | reload`
- A drop-down list draws no picker here: the screen lists its `options`, pick one with
  `bash scripts/web/gesture.sh choose X Y "option"`.
- Type: `python3 scripts/web/type.py "text"` (tap the field first).
- A link to a blocked host is not loaded: the screen says where it would have gone. A link that
  opens a new tab brings it to the front; `back` closes it.

## About this app (read first)
Sangoub is a food and grocery delivery app for Egypt, in Arabic, right to left.
A customer browses stores (restaurants, a hypermarket, a pharmacy, a supermarket),
opens products, picks options such as size or weight, and fills a cart.
This app is connected to the LIVE service: real stores and real couriers.

## Hard limits (never break these, whatever the persona's goal says)
- Stay a guest. Never sign in, never create an account, never request a code by
  phone or e-mail, never type a phone number or an e-mail address anywhere.
- Never place an order. You may add items to the cart and open the cart, and you may
  open the checkout screen to read it. Never press the final button that confirms,
  sends or pays for an order (for example: «تأكيد الطلب», «إرسال الطلب», «ادفع», Confirm, Pay).
  If the next step asks you to log in, stop that path: it is the expected end.
- Never send a message, a rating, a complaint or a support request.
- If you are unsure whether a button sends something to a real store, do not press it.

## Rules
- Take a screenshot after EVERY action and look at it before the next one. Number them in order.
- Never clear app data or reinstall. Never use a real e-mail: use the test address pattern
  given in your persona (`email`), or `success+<persona>@simulator.amazonses.com`.
- A blocked step is a finding, not the end of the test. Write it down, then try what a
  real user would: change ONE thing at a time (another e-mail such as `<persona>@example.com`,
  all lower case, a longer password, scroll, go back, another button) until you get through.
- Before you report that a setting does nothing, leave the screen it changes (back to the
  main screen), open that screen again and look. Many apps read settings only when a screen opens.
- Budget: about 30 actions, then write the report. Use it: stop earlier only if the app
  crashes twice, or after 4 different attempts on the same blocked step.
- Write everything under `results/<persona>/`. Nothing else.
- The persona's goal means, for this app: browse as a guest, find a store, open
  products, choose options, add to the cart and open the cart, within the hard limits above.

## What to check (this app)
1. First launch until the home screen: slider, store logos, sections.
2. Arabic and right to left: text, icons, arrows, numbers, prices with «ج.م».
3. Open at least two stores: a restaurant and «هايبر وان» (large catalog, sub-categories,
   search). In هايبر وان, search for a product and open one sold by weight («بالوزن»):
   check that choosing a weight changes the price.
4. Product sheet: images, options (size, weight, add-ons), quantity, add to cart.
5. Cart: quantities, totals, removing an item, what a guest is asked to do next.
6. Layout on THIS device: cut text, overlapping elements, buttons under the home bar,
   large text sizes, tablet use of space.
7. Empty and error states: a search with no result, a closed store, slow loading.

## Final report
Write both files with the Write tool (writing through the shell is blocked).
1. `results/<persona>/report.md`
   - 5-line summary with the device.
   - Issues, most severe first. For each: screenshot number(s), steps to reproduce,
     actual result, expected result, severity (blocker / major / minor / cosmetic).
   - Device-specific layout problems (same format, shorter).
   - The persona's opinion in their own words: would they keep the app? score /10.
2. `results/<persona>/findings.json`:
   `{"score": 7, "issues": [{"title": "...", "severity": "major", "screen": "Sign-up", "screens": ["05", "06"]}]}`
