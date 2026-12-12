import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/widgets/launch_popup.dart';
import 'package:shared_preferences/shared_preferences.dart';

Map<String, dynamic> _popup(String frequency, {String id = 'popup-1'}) => {
  'id': id,
  'imageUrl': '',
  'targetType': 'offers',
  'frequency': frequency,
};

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
    LaunchPopupMemory.resetRun();
  });

  test('once shows a popup a single time, until it is saved again', () async {
    final memory = LaunchPopupMemory(await SharedPreferences.getInstance());
    expect(memory.shouldShow(_popup('once')), isTrue);
    await memory.markShown(_popup('once'));
    LaunchPopupMemory.resetRun();
    expect(memory.shouldShow(_popup('once')), isFalse);
    expect(memory.shouldShow(_popup('once', id: 'popup-2')), isTrue);
  });

  test('daily shows again on the next day', () async {
    final memory = LaunchPopupMemory(await SharedPreferences.getInstance());
    final today = DateTime(2026, 12, 12, 9);
    await memory.markShown(_popup('daily'), now: today);
    LaunchPopupMemory.resetRun();
    expect(
      memory.shouldShow(
        _popup('daily'),
        now: today.add(const Duration(hours: 5)),
      ),
      isFalse,
    );
    expect(
      memory.shouldShow(
        _popup('daily'),
        now: today.add(const Duration(days: 1)),
      ),
      isTrue,
    );
  });

  test('every open shows once per app launch', () async {
    final memory = LaunchPopupMemory(await SharedPreferences.getInstance());
    await memory.markShown(_popup('every_open'));
    expect(memory.shouldShow(_popup('every_open')), isFalse);
    LaunchPopupMemory.resetRun();
    expect(memory.shouldShow(_popup('every_open')), isTrue);
  });

  test('each popup is remembered on its own', () async {
    final memory = LaunchPopupMemory(await SharedPreferences.getInstance());
    await memory.markShown(_popup('once', id: 'welcome'));
    await memory.markShown(_popup('once', id: 'big-basket'));
    LaunchPopupMemory.resetRun();
    expect(memory.shouldShow(_popup('once', id: 'welcome')), isFalse);
    expect(memory.shouldShow(_popup('once', id: 'big-basket')), isFalse);
    expect(memory.shouldShow(_popup('once', id: 'gov-district')), isTrue);
  });

  test('a popup seen before the update stays seen', () async {
    SharedPreferences.setMockInitialValues({
      'sangoub_launch_popup_seen_v1': 'popup-old|2026-12-10',
    });
    final memory = LaunchPopupMemory(await SharedPreferences.getInstance());
    expect(memory.shouldShow(_popup('once', id: 'popup-old')), isFalse);
    await memory.markShown(_popup('once', id: 'popup-new'));
    LaunchPopupMemory.resetRun();
    expect(memory.shouldShow(_popup('once', id: 'popup-old')), isFalse);
    expect(memory.shouldShow(_popup('once', id: 'popup-new')), isFalse);
  });

  test('one popup per app opening', () async {
    final memory = LaunchPopupMemory(await SharedPreferences.getInstance());
    expect(LaunchPopupMemory.shownThisRun, isFalse);
    await memory.markShown(_popup('every_open'));
    expect(LaunchPopupMemory.shownThisRun, isTrue);
  });

  testWidgets('the image opens the target and the close button does not', (
    tester,
  ) async {
    final results = <bool>[];
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async =>
                results.add(await showLaunchPopup(context, _popup('once'))),
            child: const Text('open'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('launch-popup-close')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('launch-popup-image')));
    await tester.pumpAndSettle();
    expect(results, [false, true]);
    // Newer Flutter versions can deliver a late system-fonts message that
    // schedules a frame; let it arrive and flush it before the test ends.
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pumpAndSettle();
  });
}
