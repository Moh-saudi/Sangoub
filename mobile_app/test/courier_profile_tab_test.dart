import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/core/services/courier_profile.dart';
import 'package:sangoub_customer_app/core/services/courier_service.dart';
import 'package:sangoub_customer_app/core/services/notification_presentation.dart';
import 'package:sangoub_customer_app/providers/courier_controller.dart';
import 'package:sangoub_customer_app/screens/courier/courier_profile_tab.dart';

import 'bundled_fonts.dart';

class _Profiles extends CourierProfileStore {
  CourierProfile? saved;

  @override
  Future<CourierProfile?> load() async => const CourierProfile(
    fullName: 'أيمن',
    phone: '01000000000',
    storeId: 's1',
    courierStatus: 'active',
    vehicleRecorded: false,
  );

  @override
  Future<void> save(CourierProfile profile) async => saved = profile;
}

class _Phone extends CourierNotificationSettings {
  bool enabled = true;
  bool muted = false;
  bool mutingFails = false;

  @override
  Future<({bool enabled, bool muted})> load(String uid) async =>
      (enabled: enabled, muted: muted);

  @override
  Future<bool> setEnabled(String uid, bool value) async {
    enabled = value;
    return true;
  }

  @override
  Future<bool> setMuted(String uid, bool value) async {
    if (mutingFails) return false;
    muted = value;
    return true;
  }

  @override
  Future<void> openPhoneSettings() async {}
}

void main() {
  late List<Map<String, dynamic>> calls;
  late _Profiles profiles;
  late _Phone phone;
  late CourierController controller;

  Future<void> open(WidgetTester tester) async {
    await loadBundledTestFonts();
    tester.view.physicalSize = const Size(390, 3200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    calls = [];
    profiles = _Profiles();
    phone = _Phone();
    controller = CourierController(
      profiles: profiles,
      service: CourierService(
        token: () async => 'token',
        client: MockClient((request) async {
          final body = jsonDecode(request.body) as Map<String, dynamic>;
          calls.add(body);
          return http.Response.bytes(
            utf8.encode(
              jsonEncode(
                body['action'] == 'courier-account'
                    ? {
                        'storeName': 'كافيه',
                        'offDuty': false,
                        'nationalId': '29501011234567',
                        'drugTestStatus': 'passed',
                        'licenseExpiryDate': '2020-01-01',
                      }
                    : {'ok': true},
              ),
            ),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        }),
      ),
    );
    addTearDown(controller.dispose);
    await tester.runAsync(() async {
      await controller.refreshProfile();
      await controller.refreshRecord();
    });
    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: Scaffold(
            body: CourierProfileTab(
              controller: controller,
              email: 'c@x.test',
              userId: 'c1',
              onNotifications: () {},
              onSignOut: () {},
              notifications: phone,
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
  }

  Switch switchIn(WidgetTester tester, String key) => tester.widget<Switch>(
    find.descendant(
      of: find.byKey(ValueKey(key)),
      matching: find.byType(Switch),
    ),
  );

  testWidgets('every recorded field is listed, also when it is empty', (
    tester,
  ) async {
    await open(tester);
    expect(find.text('29501011234567'), findsOneWidget);
    expect(find.text('كافيه'), findsOneWidget);
    expect(find.text('سليم'), findsOneWidget);
    expect(find.text('2020-01-01 (منتهية)'), findsOneWidget);
    expect(find.text('الفيش الجنائي'), findsOneWidget);
    expect(find.text('غير مسجل'), findsWidgets);
    expect(find.byKey(const ValueKey('courier-record-request')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('details change only after edit, and only on save', (
    tester,
  ) async {
    await open(tester);
    expect(find.byType(TextField), findsNothing);
    expect(find.byKey(const ValueKey('courier-profile-save')), findsNothing);

    await tester.tap(find.byKey(const ValueKey('courier-profile-edit')));
    await tester.pump();
    final name = find.byKey(const ValueKey('courier-profile-name'));
    await tester.enterText(name, 'اسم آخر');
    await tester.tap(find.byKey(const ValueKey('courier-profile-cancel')));
    await tester.pump();
    expect(profiles.saved, isNull);
    expect(find.text('اسم آخر'), findsNothing);

    await tester.tap(find.byKey(const ValueKey('courier-profile-edit')));
    await tester.pump();
    await tester.enterText(name, 'أيمن علي');
    await tester.tap(find.byKey(const ValueKey('courier-profile-save')));
    await tester.pumpAndSettle();
    expect(profiles.saved?.fullName, 'أيمن علي');
    expect(find.byType(TextField), findsNothing);
  });

  testWidgets('notifications are muted and stopped from the settings', (
    tester,
  ) async {
    await open(tester);
    expect(switchIn(tester, 'courier-setting-push').value, isTrue);

    await tester.tap(find.byKey(const ValueKey('courier-setting-mute')));
    await tester.pumpAndSettle();
    expect(phone.muted, isTrue);
    expect(switchIn(tester, 'courier-setting-mute').value, isTrue);

    phone.mutingFails = true;
    await tester.tap(find.byKey(const ValueKey('courier-setting-mute')));
    await tester.pumpAndSettle();
    expect(switchIn(tester, 'courier-setting-mute').value, isTrue);

    await tester.tap(find.byKey(const ValueKey('courier-setting-push')));
    await tester.pumpAndSettle();
    expect(phone.enabled, isFalse);
    expect(switchIn(tester, 'courier-setting-push').value, isFalse);
    expect(switchIn(tester, 'courier-setting-mute').onChanged, isNull);
  });

  testWidgets('the courier stops work from the settings', (tester) async {
    await open(tester);
    await tester.tap(find.byKey(const ValueKey('courier-setting-work')));
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pumpAndSettle();
    final duty = calls.where((call) => call['action'] == 'courier-duty');
    expect(duty.single['working'], isFalse);
    expect(controller.offDuty, isTrue);
    expect(find.text('أنت متوقف عن العمل'), findsOneWidget);
  });

  test('a muted notification is shown without a sound', () {
    final muted = NotificationPresentation.details(muted: true);
    expect(muted.android?.playSound, isFalse);
    expect(muted.android?.channelId, 'sangoub_silent_v1');
    expect(muted.iOS?.presentAlert, isTrue);
    expect(muted.iOS?.presentSound, isFalse);
  });
}
