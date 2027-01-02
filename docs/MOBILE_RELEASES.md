# Mobile Releases Registry (Android / iOS Parity)

This file is the single source of truth for mobile release versions, locally built Android artifacts, changelogs, and iOS parity handoff notes so Claude Code can align every new iOS/TestFlight release with the latest Android build.

> Binary artifacts (`.aab`, `.apk`, `.ipa`, debug symbols) are **never** committed to git. Store them locally under `mobile_app/build/releases/<version>/` (gitignored via `mobile_app/.gitignore`).

## Release Status Table

| Version | Build | Base Commit | Android Status | iOS Status | Notes |
| --- | --- | --- | --- | --- | --- |
| `1.0.14+52` | `52` | `11677f2` | Not built | TestFlight upload workflow succeeded (2027-01-02) | Courier and cashier homes, guides, standard wording. See notes 22 and 23 |
| `1.0.14+53` | `53` | `a704400` | Not built | TestFlight upload workflow succeeded (2027-01-02) | Dispatch notifications, smaller work text, the real duty switch. See notes 24 to 26 |
| `1.0.14+51` | `51` | `5d67c4c` | Not built | TestFlight upload workflow succeeded (2027-01-02) | Support buttons, courier order on a full map. See notes 20 and 21 |
| `1.0.14+50` | `50` | `main` before note 20 | Not built | TestFlight upload | Dock, courier picker map, icons. See note 19 |
| `1.0.14+49` | `49` | `main` after the courier redesign | Not built | TestFlight upload, build number given to the workflow (`pubspec.yaml` stays at `47`) | Cashier and courier on the shared design. See note 18 |
| `1.0.14+48` | `48` | `5f53a47` | Not built | In TestFlight (2027-01-01) | Uploaded with the workflow's build number |
| `1.0.14+47` | `47` | `7ad032e` | Built locally & signed (`AAB`), to replace `45` in the Production release before review | **Pending** (align with Android `1.0.14+47`) | AAB `D:\Sangoub-release\sangoub-1.0.14-47.aab`, SHA-256 `93093bdc7c14f56bdc249c6243dc647bea631f41f031180d4f18cc83e6359d15`. Adds the courier's account with Sangoub, the ringing courier request (server rings builds `47`+ only), the cashier's courier map and zone delivery prices at checkout. Built without `--obfuscate` |
| `1.0.14+45` | `45` | `e50629e` | **Superseded by `47`** (in a Production draft, not sent for review) | **Pending** (align with Android `1.0.14+45`) | Supersedes Play Production `versionCode 44`; keep `public/app/android-version.json` at `32` until build `45` is live on Play |
| `1.0.14+33` | `33` | `d04cb4d` | **Superseded (not uploaded)** | Superseded | Play Production already had `versionCode 44`, so `33 < 44` could not upgrade existing users |
| `1.0.13+32` | `32` | `ec34890` | Live baseline recorded in repo (`latestBuild: 32`) | Previous baseline | Last Play build tracked in `public/app/android-version.json` |

---

## Android `1.0.14+45` (2026-12-31)

- **Version in `mobile_app/pubspec.yaml`:** `1.0.14+45` (bumped from `1.0.14+33` to supersede Play Production `versionCode 44`)
- **Base source commit:** `e50629e` (`e50629ee2209b733aaa422157228e1adfb17f462` — same `mobile_app/` source as `d04cb4d`, plus web-only fleet-intelligence redesign)
- **Build environment:** Flutter `3.44.6`, Dart `3.12.2`, Android SDK `36.0.0`, OpenJDK `17.0.21+9`
- **Build flags:** `--release --no-pub --obfuscate --split-debug-info=build/symbols`
- **Local output directory (Windows, gitignored):** `D:\Sangoub\mobile_app\build\releases\1.0.14+45\`
- **Debug symbols:** `D:\Sangoub\mobile_app\build\releases\1.0.14+45\symbols\` (3 files)
- **Checksums file:** `D:\Sangoub\mobile_app\build\releases\1.0.14+45\SHA256SUMS.txt`

### Artifacts

| File | Size | SHA-256 |
| --- | --- | --- |
| `sangoub-1.0.14+45-release.aab` | `91588023` bytes (`87.35 MB`) | `cb8f731deb73f943a30e669f4bc55c85361030a621af0d465a2b986791d015a9` |
| `sangoub-1.0.14+45-release.apk` | `97916579` bytes (`93.38 MB`) | `86f7d04d692ae9a580ebc1cfcf01c69ee8d0364d536d9f4466640ef226a55625` |

> Play Console note: Existing Production had `versionCode 44`. Build `45` preserves identical device compatibility (`12,728` phones / `7,007` tablets) and allows all existing users on `44` to upgrade cleanly.

---

## Android `1.0.14+33` (2026-12-31 — Superseded, not uploaded)

- **Version in `mobile_app/pubspec.yaml`:** `1.0.14+33` (bumped from `1.0.13+32`)
- **Base source commit:** `d04cb4d` (`d04cb4d3f9509c72a362109896d9446731b58374`)
- **Build environment:** Flutter `3.44.6`, Dart `3.12.2`, Android SDK `36.0.0`, OpenJDK `17.0.21+9`
- **Build flags:** `--release --no-pub --obfuscate --split-debug-info=build/symbols`
- **Local output directory (Windows, gitignored):** `D:\Sangoub\mobile_app\build\releases\1.0.14+33\`
- **Debug symbols:** `D:\Sangoub\mobile_app\build\releases\1.0.14+33\symbols\` (3 files)
- **Checksums file:** `D:\Sangoub\mobile_app\build\releases\1.0.14+33\SHA256SUMS.txt`

### Artifacts

| File | Size | SHA-256 |
| --- | --- | --- |
| `sangoub-1.0.14+33-release.aab` | `91587629` bytes (`87.34 MB`) | `70395c14fa5087689d7a33a218f12d0738874ed792873736bd917a458c8a12ff` |
| `sangoub-1.0.14+33-release.apk` | `97916579` bytes (`93.38 MB`) | `06221bed856e47252afa6c94163607c4c81e8e8425b1dadb184d1885696189c7` |

### Changelog Since `1.0.13+32` (`ec34890..d04cb4d`, `mobile_app/`)

#### Courier Mode
- `d04cb4d` — Added GPS-off / permission-denied presence telemetry (`_detectLocationStatus()`), hardened the incoming-order ringing loop with explicit `AudioContext` (`notificationRingtone` + `stayAwake: true` on Android, `AVAudioSessionCategory.playback` + `mixWithOthers` on iOS) and a 2-second `_ringWatchdog`, removed the pickup handover-code bypass button in `courier_order_screen.dart`, and added refresh + 8-second auto-poll for the handover code.
- `1a54eef` — Start receiving nearby requests without waiting a minute for GPS (instant quick GPS, 250 m accuracy, 40 s timeout).
- `963643e` — Persist courier availability across app restarts, renew availability from the location stream (works with screen off), and show a first-time Android battery-limit tip.
- `ba8a5be` / `f2f7843` / `cf7ba72` — Courier settings and full record, iPhone announcements and sounds, touch-effect fix and UTF-8 test fix.

#### Cashier Mode
- `5323dc9` — Cashier follows the accepted courier to the store with an ETA.
- `6635194` — Store receipts show the customer's whole bill and fit 72 mm printers.
- `448a8c6` — Store staff work log with reports and staff lines in the statement.
- `8d20e42` — Vibrate the cashier's phone on a new order.
- `1b02432` — Dedicated account screen for the cashier.
- `ea5c63b` — Let the cashier choose a courier with a 60-second answer window.
- `b25e95c` — Hand orders to couriers with a 4-digit handover code.
- `8a22ba5` — Added cashier mode for store orders.

#### Customer, Storefront & Infrastructure
- `9847557` — Track `/qr`, `/event`, and flyer visits under the dedicated `qr` analytics source.
- `f6561b9` — Centralized Arabic error messages (`app_error_messages.dart`) blocking raw network/SDK error leaks.
- `2864a21` — Flutter web/iOS/Android visitor tracking wired to Worker `/api/visitors`.
- `242caf2` — Cache `app_content` locally for instant hero slider startup with a 2:1 skeleton slot.
- `3876e08` — Branded Google OAuth routed through `https://sangoub.el7lm.com` with graceful fallback.
- `9687b75` — Lock hero slider container to a fixed 2:1 cover layout and enforce 2:1 upload dimensions.
- `ab0ba92` / `bf1b004` / `48f3d63` / `541765b` — Paged large store catalogs, subcategories, weight/size price labels, uploaded store pictures, and archive visibility compatibility.
- `28f6a83` — Serve the customer app as the site's storefront.
- `7e58c33` / `a6f3c5c` / `c343a41` / `2e349b4` / `ce8db7e` / `8f07e27` — iOS APNs token request at launch, iPhone notification registration, notification tap routing (including couriers), squirrel call notification sound (`sangoub_courier_call.wav`), and address saving fixes.
- `1f272a7` / `c769553` — First App Store release scoped to iPhone only and explicit AI consent wording for voice/photo lists.
- `13ddc8d` / `4f4add9` — Payment dialog refresh, free unpaid card orders, and transfer details passthrough.
- `37a3d98` / `ead643d` — Full-size rounded product photos, centered home banners, and tighter bulk-order product cards.
- `00512e9` — iOS TestFlight upload workflow and locked-iPhone courier background location.

### Build Notes / Warnings Observed
- `package_info_plus` warns that it applies the Kotlin Gradle Plugin (KGP); harmless for Flutter `3.44.6`, track for future Flutter upgrades.
- ELF DWARF debug info warning (`--strip`) is expected with `--obfuscate --split-debug-info=build/symbols`; symbols are saved under `symbols/`.

---

## iOS Parity & Release Handoff Notes for Claude

When preparing the next iOS / TestFlight release:

1. **Version alignment:** `mobile_app/pubspec.yaml` is now at `1.0.14+45`. Use `1.0.14+45` for iOS so both stores match. If build number `45` already exists in App Store Connect, increment the build number (e.g., `1.0.14+46`) and update this table.
2. **Verify continuous courier ringing on iOS (`courier_home_screen.dart`):**
   - Check `AudioContextIOS(category: AVAudioSessionCategory.playback, options: const {AVAudioSessionOptions.mixWithOthers})` plays `assets/sounds/sangoub_courier_call.wav` continuously (including with the mute switch / background transition) until the courier accepts or rejects.
   - Confirm `mobile_app/ios/Runner/sangoub_courier_call.wav` is bundled in the Xcode target and matches the APNs notification sound name (`sangoub_courier_call`).
   - Verify the 2-second `_ringWatchdog` stops cleanly on accept, reject, timeout, or screen dispose.
3. **Verify iOS location status & background tracking:**
   - Check `_detectLocationStatus()` in `mobile_app/lib/providers/courier_controller.dart` reports `ok`, `gps_off`, `permission_denied`, or `unknown` accurately on iOS (both When-In-Use and Always permissions).
   - Confirm `UIBackgroundModes` includes `remote-notification` and `location` (present in `mobile_app/ios/Runner/Info.plist`) and locked-iPhone location updates keep renewing availability.
4. **Verify handover code enforcement:**
   - Confirm the courier pickup screen (`courier_order_screen.dart`) no longer shows a bypass button and polls/refreshes cleanly until the store submits the 4-digit handover code.
5. **Do NOT bump `public/app/android-version.json` prematurely:**
   - Keep `public/app/android-version.json` at `latestBuild: 32` until Android build `45` is actually published and live on Google Play, then update `latestBuild` to `45`.
6. **Pending Supabase SQL migrations (verify status before release):**
   - `supabase/migrations/20261230180000_nearby_availability_15min.sql` — Extends nearby courier listing expiry from `90 seconds` to `15 minutes`.
   - `supabase/migrations/20261231000100_courier_presence_location_status.sql` — Optional `location_status` column on `public.courier_presence` (server falls back gracefully if not yet applied).
7. **Store-courier live GPS presence (added on `main` after `1.0.14+47`):**
   - On-duty store couriers (`store_id` set, `off_duty = false`) now send `receiving: true` and a quick GPS fix during `_reportPresence()`, as well as immediately on `refreshProfile()`, `refreshRecord()`, and `setWorking(...)`.
   - Server/admin map fixes take effect immediately for already-installed builds including `1.0.14+47` (iOS TestFlight / Android draft); include the Dart changes in the next mobile build after `47`.
8. **Immediate courier inbox refresh on notification tap (added on `main` after `1.0.14+47`):**
   - `CourierHomeScreen.openNotification` now calls `Future.wait([_controller.refreshTasks(), _controller.checkInbox()])` so tapping a nearby/store dispatch notification opens the waiting accept/reject request card immediately without waiting for the 6-second polling timer.
9. **Checkout inline phone & map-location actions + permanent address saving (added on `main` after `1.0.14+47`):**
   - `CheckoutInvoiceScreen` now always displays a compact «التوصيل إلى» card (showing saved title + street/area + «تغيير» when coordinates exist, or a warm prompt with «إضافة مكان التوصيل» otherwise).
   - Picking a location from the checkout map automatically saves it to `customer_addresses` via `CustomerAddressBook().write('add', ...)` and reloads saved addresses so future checkouts auto-select it.
   - Footer warning banners now include inline one-tap buttons next to the message: **«إضافة مكان التوصيل»** (`checkout-banner-location-btn`) and **«إضافة رقم الهاتف»** (`checkout-banner-phone-btn`).
   - Added a direct quick bottom sheet (`_openPhoneQuickSheet`) to validate and save an Egyptian mobile number (`01[0125]xxxxxxxx`) straight from checkout and the customer card without leaving the cart.
10. **Delivery location dialog Web GPS, pin coordinates & input polish (added on `main` after `1.0.14+47`):**
    - `DeliveryLocationDialog` now handles Web browsers safely (skips unsupported `Geolocator.getLocationAccuracy()` / `openAppSettings()` calls, catches `UnsupportedError`/`UnimplementedError`, and uses `getCurrentPosition` with a medium-accuracy retry fallback).
    - `_outsideCoverage` and `_confirm()` now fall back to the visible map pin (`_point ?? _center`) so confirming without dragging always saves valid coordinates to `customer_addresses`.
    - Polished the address text field (`44px` height, soft neutral border, orange focus border, comfortable vertical padding) so text is no longer clipped.
11. **Courier offers end at once (added after `1.0.14+47`, needs build `48` or later):**
    - The next build number must be `48` or later: the server sends the Android "offer is over" message only to builds `48`+ (`FIRST_CLOSING_BUILD` in `server/customerNotificationDelivery.ts`).
    - Android: when another courier takes the order, or the administration assigns or cancels it, the ring stops and a silent notification takes its place. The ring continues if another order still waits for that courier.
    - iPhone: the server replaces a single-order offer with a silent notification through `apns-collapse-id`, also on already installed builds. Check on a real iPhone that the sound stops too.
    - The open offer closes by itself and says why, and shows the courier's net pay (fee, commission, tip).
    - The cashier's courier screen shows how many couriers are asked («بنسأل 8 مناديب»), counts down the real time, and no longer asks couriers one by one during a broadcast.
    - No SQL migration is needed.
12. **Couriers appear with their own photo (added after `1.0.14+47`, needs the next build):**
    - Cashier: in the courier list, on both maps, on the tracking card and on the order itself. Customer: on the route map.
    - A courier without a photo, or whose photo does not load, appears as the Sangoub squirrel with a helmet (`assets/images/courier_default.webp`). Couriers add the photo in the app's profile tab.
    - The server sends the address as `avatarUrl` / `courierAvatarUrl`. No SQL migration is needed.
13. **An untouched map pin is no longer saved silently (added after `1.0.14+47`, needs the next build):**
    - The address window opens on a fixed spot in the capital. A customer who typed an address without choosing a point had that spot saved as their location; the fee and the courier followed it. The window now asks «الدبوس على مكانك بالظبط؟» first.
    - Nothing is asked after the customer moves the map, picks a search result or uses GPS, or when the address already has a point.
14. **One window for a new customer's missing details (added after `1.0.14+47`, needs the next build):**
    - Checkout now says what is missing and opens one window for it: name (when the sign-in gave none), mobile number and delivery address. It opens on the order button, and by itself right after signing in from the cart.
    - The order is not sent from that window: the delivery fee follows the address, so the customer returns to the cart and confirms the new total. Nothing missing, nothing asked.
15. **Cashiers edit their own photo, name and number (added after `1.0.14+47`, needs the next build):**
    - «حسابي» in cashier mode has «تعديل بياناتي». The email, the store and the permissions stay with the administration. The photo is the account owner's, never the store's logo.
    - A courier without a photo sees a reminder he can close, and changes his picture straight from the camera badge.
    - On the site: the accounts table no longer shows the store's logo as the person's photo, and a photo uploaded there is stored properly instead of being cut. No SQL migration is needed.
16. **Cashier orders in one list (added after `1.0.14+47`, needs the next build):**
    - The stage tabs are gone. «الطلبات» is one list: what needs the cashier first (new orders, ready ones without a courier), then preparing, then waiting for a courier; orders that left are folded.
    - An order opens in its own page with its four steps, items, papers and courier, and the next step fixed at the bottom. Accepting opens it, and «الطلب اللي بعده» goes on. From 840 px the list stands beside the open order.
    - A new order is announced above whatever is open.
    - «الطلبات», «شغلي» and «حسابي» are labelled sections (bottom bar on a phone, side rail from 600 px), with the number of orders that need the cashier always in sight.
    - An order warns in amber, then red, by its age: new 5/10 minutes, preparing 20/35, ready 30/45 (`OrderWait` in `cashier_order_parts.dart`).
    - While preparing, the cashier can tick each item. If some were ticked and others missed, the app asks before couriers are called. Ticks stay on that phone until the app closes.
    - A wrong handover code is said inside the dialog.
17. **Kitchen ticket printing fixed, and printing again (dashboard: on deploy; phone: needs the next build):**
    - Sangoub Printer now prints the kitchen ticket of an order accepted while the dashboard was closed, reloading, hidden or busy printing. A failed ticket is tried three times, then shown in the dashboard with «اطبع تاني».
    - The kitchen ticket prints on acceptance and the invoice when ready. The receipt window has a button for each, and none that prints both.
    - The cashier's phone shows how each paper printed and asks the store computer to print it again. A repeated kitchen ticket is marked «نسخة تانية من نفس الطلب».
    - Needs `supabase/migrations/20270102090000_store_print_jobs.sql`. Until it is applied, the phone hides the papers and automatic printing still works.
18. **Courier app on the shared design, tips and percentages (added after iOS build `48`, needs build `49` or later):**
    - Courier screens use `lib/design` like the cashier's: pages are swiped, the bell opens a curtain under the header, the store's logo stands on the map, and the next step is fixed at the bottom.
    - The courier sees the customer's tip on the order, in history and in earnings. The store's screens, papers and totals leave it out.
    - A nearby order says only what the courier earns. Sangoub's percentage appears in the courier's account only; the server no longer sends it, so installed builds stop showing it too.
    - An administrator sets a percentage per courier in «حسابات المناديب». Needs `supabase/migrations/20270104090000_courier_own_commission.sql` (applied 2027-01-02).
19. **Sections under every page, more map, one family of icons (added after iOS build `49`, needs the next build):**
    - Cashier and courier have the customer's kind of dock (`AppDock`), and it stays under an open order, the courier picker and the account's entries. On an iPhone the cashier's bar no longer leaves an empty strip above it.
    - Choosing a courier: the map fills the page and the couriers are a sheet over it, pushed down for more map or up for more list. The store stays in the middle of the part of the map that shows.
    - Icons are Lucide, as in the customer's pages and the website, from `assets/icons/SangoubLucide.ttf` (`AppIcons`).
20. **Calling Sangoub and writing to it are two buttons, and couriers are not counted (added after iOS build `50`, needs the next build):**
    - Cashier, courier and customer each have a direct call to `01029613338` and, apart from it, a WhatsApp message (`sangoub_support.dart`, `sangoub_contact.dart`).
    - The cashier no longer reads how many couriers are asked or near: it says the nearest one is being looked for.
21. **Courier order on a full map, and how far an offer is (added after iOS build `50`, needs the next build and the server of the same commit):**
    - The order page is a map with a sheet over it, as in the cashier's courier picker. The sheet's title says how far the next stop is. The store stands above its point and the customer below it, so neither hides the other from far away.
    - An offer shows the store's picture, the road and the time to it, and from it to the customer. A store farther than the search distance is said to be out of range; the courier can still accept (`server/courierOfferPlace.ts`).
22. **Courier home with the day's earnings, one switch and a guide (added after iOS build `51`, needs the next build and the server of the same commit):**
    - The home opens with today's net earnings beside the Sangoub scooter (`ride_hero.dart`), which drives while the courier is online, and one large switch (`duty_switch.dart`). Under it: the orders in hand, or what the app is waiting for, then the last deliveries.
    - The net of each trip comes from `courier_ledger` (action `courier-earnings`, field `net`). An older server sends none and the home shows a dash.
    - A new order shows the earnings first, then the two stops with their distance and time, and the time left running out along its top.
    - The question mark explains the home step by step (`tour.dart`); it also opens by itself once.
    - Courier wording is standard Arabic: المحفظة, الطلبات, رمز, متصل, نقدًا.
23. **Cashier on the same look and wording (added after iOS build `51`, needs the next build):**
    - The store's name and, under it, how many orders need the cashier now stand on the dark top with the Sangoub squirrel (`store_hero.dart`). Going down the list or to another stage folds it, so the orders keep their room.
    - A new order slides in above the open page on a light strip. The question mark and «حسابي» open a guide of five steps.
    - Cashier wording is standard Arabic: سجل العمل, قيد التجهيز, غير متوفر, رمز, المتجر.
24. **Dispatch notifications, and what a courier missed (added after iOS build `52`; needs the next build, the server of the same commit and migration `20270105090000_dispatch_timing_and_missed.sql`):**
    - Server and database only, for every installed app: reminders after 30 s (phones that ring once), 1.5 min and 4 min; the store is told after 1 min; an offer stays open during the whole search; a courier who starts receiving gets the waiting orders at once; a courier far away in the last 12 h is not asked; offers go to the phone last used.
    - Needs the next build: the card on the courier home with the orders and earnings missed while away (`courier-missed`).
    - Apply the migration before the server is merged.
25. **Smaller text for the cashier and the courier (added after iOS build `52`, needs the next build):**
    - The work sizes in `design/tokens.dart` are now 12, 13, 14, 15, 17 and 20 (were 13, 15, 16, 18, 20 and 24), and text grows by 15% at most on a phone set to large text (was 30%), so it does not outgrow the cards.
26. **The switch on the courier's home is the real one (added after iOS build `52`, needs the next build):**
    - It could not be pressed with an order in hand, nor by a store's courier on duty, and turning it off left the courier on duty. It now saves the same state as the switch in the account (`off_duty`), at any time; off means no new orders until it is on again.
    - `20270105090000_dispatch_timing_and_missed.sql` was applied to production on `2027-01-02`.
