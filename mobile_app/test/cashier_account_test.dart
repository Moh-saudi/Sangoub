import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:sangoub_customer_app/core/services/cashier_alerts.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_account_screen.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_profile_sheet.dart';
import 'package:sangoub_customer_app/screens/courier/courier_profile_tab.dart'
    show CourierNotificationSettings;

import 'bundled_fonts.dart';

const _shots = bool.fromEnvironment('VOLT_SHOTS');

class _Notifications extends CourierNotificationSettings {
  _Notifications({this.phoneAllows = true});

  bool enabled = false;
  final bool phoneAllows;
  bool openedSettings = false;

  @override
  Future<({bool enabled, bool muted})> load(String uid) async =>
      (enabled: enabled, muted: false);

  @override
  Future<bool> setEnabled(String uid, bool value) async {
    enabled = value && phoneAllows;
    return enabled;
  }

  @override
  Future<bool> setMuted(String uid, bool muted) async => true;

  @override
  Future<void> openPhoneSettings() async => openedSettings = true;
}

class _Alerts extends CashierAlerts {
  bool sound = true;
  bool vibrateOn = true;
  int vibrations = 0;

  @override
  Future<({bool sound, bool vibrate})> load() async =>
      (sound: sound, vibrate: vibrateOn);

  @override
  Future<void> setSound(bool on) async => sound = on;

  @override
  Future<void> setVibrate(bool on) async => vibrateOn = on;

  @override
  Future<void> vibrate() async => vibrations++;
}

class _Photos extends CashierPhotoSource {
  int uploads = 0;

  @override
  Future<({Uint8List bytes, String contentType})?> pick(
    ImageSource source,
  ) async => (
    bytes: base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    ),
    contentType: 'image/png',
  );

  @override
  Future<String> upload(
    String userId,
    Uint8List bytes,
    String contentType,
  ) async {
    uploads++;
    return 'https://photos.test/$userId.png';
  }
}

class _Location extends CashierLocationAccess {
  _Location();
  bool allowed = false;

  @override
  Future<bool> granted() async => allowed;

  @override
  Future<bool> request() async => allowed = true;
}

Widget _screen(
  _Notifications notifications,
  _Location location, {
  Future<void> Function()? onSignOut,
  _Alerts? alerts,
}) => MaterialApp(
  key: UniqueKey(),
  home: CashierAccountScreen(
    userId: 'u1',
    name: 'كاشير هايبر وان',
    email: 'cashier.hyperone@san.com',
    storeName: 'هايبر وان',
    version: '1.0.13 (40)',
    notifications: notifications,
    location: location,
    alerts: alerts ?? _Alerts(),
    onSignOut: onSignOut ?? () async {},
    onOpenDashboard: () async {},
  ),
);

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  testWidgets('shows who is signed in and for which store', (tester) async {
    _phone(tester);
    await tester.pumpWidget(_screen(_Notifications(), _Location()));
    await tester.pumpAndSettle();
    expect(find.text('كاشير هايبر وان'), findsOneWidget);
    expect(find.text('هايبر وان'), findsOneWidget);
    expect(find.text('كاشير'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('سنجوب - الإصدار 1.0.13 (40)'),
      200,
    );
    expect(find.text('سنجوب - الإصدار 1.0.13 (40)'), findsOneWidget);
    if (_shots) {
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/cashier_account.png'),
      );
    }
  });

  testWidgets('the cashier changes their own photo, name and number', (
    tester,
  ) async {
    _phone(tester);
    final photos = _Photos();
    final saved = <CashierDetails>[];
    var fail = true;
    await tester.pumpWidget(
      MaterialApp(
        home: CashierAccountScreen(
          userId: 'u1',
          name: 'كاشير هايبر وان',
          email: 'cashier.hyperone@san.com',
          storeName: 'هايبر وان',
          version: '1',
          notifications: _Notifications(),
          location: _Location(),
          alerts: _Alerts(),
          photos: photos,
          onSignOut: () async {},
          onOpenDashboard: () async {},
          onSaveProfile: (details) async {
            if (fail) throw StateError('offline');
            saved.add(details);
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('cashier-edit-profile')));
    await tester.pumpAndSettle();
    expect(find.text('صورتك انت، مش لوجو المتجر.'), findsOneWidget);
    if (_shots) {
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/cashier_edit.png'),
      );
    }

    final save = find.byKey(const ValueKey('cashier-edit-save'));
    await tester.enterText(
      find.byKey(const ValueKey('cashier-edit-name')),
      'سارة',
    );
    await tester.enterText(
      find.byKey(const ValueKey('cashier-edit-phone')),
      '123',
    );
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(
      find.text('اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01).'),
      findsOneWidget,
    );

    await tester.enterText(
      find.byKey(const ValueKey('cashier-edit-phone')),
      '٠١٠١٢٣٤٥٦٧٨',
    );
    await tester.tap(find.byKey(const ValueKey('cashier-photo-gallery')));
    await tester.pumpAndSettle();
    expect(photos.uploads, 0);
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(
      find.text('بياناتك ما اتحفظتش. اتأكد من الإنترنت وجرّب تاني.'),
      findsOneWidget,
    );

    fail = false;
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(photos.uploads, 1);
    expect(saved.single, (
      name: 'سارة',
      phone: '01012345678',
      avatarUrl: 'https://photos.test/u1.png',
    ));
    expect(save, findsNothing);
    expect(find.text('سارة'), findsOneWidget);
    expect(find.text('01012345678'), findsOneWidget);
  });

  testWidgets('turns notifications on, or sends to the phone settings', (
    tester,
  ) async {
    _phone(tester);
    final allowed = _Notifications();
    await tester.pumpWidget(_screen(allowed, _Location()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('cashier-push')));
    await tester.pumpAndSettle();
    expect(allowed.enabled, isTrue);
    expect(find.textContaining('شغالة'), findsOneWidget);

    final blocked = _Notifications(phoneAllows: false);
    await tester.pumpWidget(_screen(blocked, _Location()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('cashier-push')));
    await tester.pumpAndSettle();
    expect(blocked.openedSettings, isTrue);
  });

  testWidgets('asks for location', (tester) async {
    _phone(tester);
    final location = _Location();
    await tester.pumpWidget(_screen(_Notifications(), location));
    await tester.pumpAndSettle();
    await tester.tap(find.text('السماح بالموقع'));
    await tester.pumpAndSettle();
    expect(find.text('الموقع مسموح'), findsOneWidget);
  });

  testWidgets('signs out only after confirming', (tester) async {
    _phone(tester);
    var signedOut = false;
    await tester.pumpWidget(
      _screen(
        _Notifications(),
        _Location(),
        onSignOut: () async => signedOut = true,
      ),
    );
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.byKey(const ValueKey('cashier-signout')),
      200,
    );
    await tester.tap(find.byKey(const ValueKey('cashier-signout')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('إلغاء'));
    await tester.pumpAndSettle();
    expect(signedOut, isFalse);
    await tester.tap(find.byKey(const ValueKey('cashier-signout')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('خروج'));
    await tester.pumpAndSettle();
    expect(signedOut, isTrue);
  });

  testWidgets('vibration can be turned off and on, and is felt when on', (
    tester,
  ) async {
    _phone(tester);
    final alerts = _Alerts();
    await tester.pumpWidget(
      _screen(_Notifications(), _Location(), alerts: alerts),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('cashier-order-vibrate')));
    await tester.pumpAndSettle();
    expect(alerts.vibrateOn, isFalse);
    expect(alerts.vibrations, 0);
    await tester.tap(find.byKey(const ValueKey('cashier-order-vibrate')));
    await tester.pumpAndSettle();
    expect(alerts.vibrateOn, isTrue);
    expect(alerts.vibrations, 1);
  });
}
