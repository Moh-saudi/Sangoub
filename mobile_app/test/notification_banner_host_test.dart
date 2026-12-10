import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/foreground_notification.dart';
import 'package:sangoub_customer_app/models/notification_tap.dart';
import 'package:sangoub_customer_app/widgets/notification_banner_host.dart';
import 'bundled_fonts.dart';

ForegroundNotification bannerEvent(String id, {String? owner = 'account-a'}) =>
    ForegroundNotification(
      title: 'عنوان تنبيه للاختبار المعزول',
      body: 'تفاصيل طويلة لاختبار الشريط العلوي دون بيانات تجارية.',
      tap: NotificationTap(screen: 'inbox', messageId: id, ownerId: owner),
    );

Widget bannerApp(
  Stream<ForegroundNotification> events, {
  String? owner = 'account-a',
  ValueChanged<ForegroundNotification>? onOpen,
  double scale = 1,
  bool accessible = false,
}) => MaterialApp(
  theme: AppTheme.lightTheme,
  builder: (context, page) => Directionality(
    textDirection: TextDirection.rtl,
    child: MediaQuery(
      data: MediaQuery.of(context).copyWith(
        textScaler: TextScaler.linear(scale),
        accessibleNavigation: accessible,
      ),
      child: NotificationBannerHost(
        events: events,
        ownerId: owner,
        onOpen: onOpen ?? (_) {},
        child: page!,
      ),
    ),
  ),
  home: Scaffold(
    appBar: AppBar(title: const Text('الرئيسية')),
    body: const SizedBox.expand(key: ValueKey('underlying-page')),
  ),
);

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets(
    'banner floats at the top without moving the page, opens its target and closes',
    (tester) async {
      final events = StreamController<ForegroundNotification>.broadcast();
      addTearDown(events.close);
      String? opened;
      await tester.pumpWidget(
        bannerApp(
          events.stream,
          onOpen: (event) => opened = event.tap.messageId,
        ),
      );
      await tester.pumpAndSettle();
      final page = tester.getRect(
        find.byKey(const ValueKey('underlying-page')),
      );
      events.add(bannerEvent('message-1'));
      await tester.pumpAndSettle();
      expect(
        tester.getRect(find.byKey(const ValueKey('underlying-page'))),
        page,
      );
      expect(
        tester
            .getTopLeft(find.byKey(const ValueKey('foreground-notification')))
            .dy,
        8,
      );
      await tester.tap(find.byKey(const ValueKey('open-notification-banner')));
      await tester.pumpAndSettle();
      expect(opened, 'message-1');
      expect(
        find.byKey(const ValueKey('foreground-notification')),
        findsNothing,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'only the latest banner is shown and it can be closed or swiped up',
    (tester) async {
      final events = StreamController<ForegroundNotification>.broadcast();
      addTearDown(events.close);
      await tester.pumpWidget(bannerApp(events.stream));
      events.add(bannerEvent('first'));
      await tester.pumpAndSettle();
      events.add(bannerEvent('second'));
      await tester.pumpAndSettle();
      expect(find.byType(Dismissible), findsOneWidget);
      expect(find.byKey(const ValueKey('message:first')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('close-notification-banner')));
      await tester.pumpAndSettle();
      expect(find.byType(Dismissible), findsNothing);
      events.add(bannerEvent('third'));
      await tester.pumpAndSettle();
      await tester.drag(find.byType(Dismissible), const Offset(0, -300));
      await tester.pumpAndSettle();
      expect(find.byType(Dismissible), findsNothing);
    },
  );

  testWidgets(
    'automatic dismissal respects accessibility and a changed owner hides old content',
    (tester) async {
      final events = StreamController<ForegroundNotification>.broadcast();
      addTearDown(events.close);
      await tester.pumpWidget(bannerApp(events.stream));
      events.add(bannerEvent('foreign', owner: 'account-b'));
      await tester.pumpAndSettle();
      expect(find.byType(Dismissible), findsNothing);
      events.add(bannerEvent('first'));
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 6));
      await tester.pumpAndSettle();
      expect(find.byType(Dismissible), findsNothing);
      await tester.pumpWidget(bannerApp(events.stream, accessible: true));
      events.add(bannerEvent('second'));
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 10));
      expect(find.byType(Dismissible), findsOneWidget);
      await tester.pumpWidget(bannerApp(events.stream, owner: 'account-b'));
      await tester.pumpAndSettle();
      expect(find.byType(Dismissible), findsNothing);
    },
  );

  testWidgets(
    'banner fits narrow RTL screens, large text and landscape without overflow',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      final events = StreamController<ForegroundNotification>.broadcast();
      addTearDown(events.close);
      for (final size in [const Size(320, 720), const Size(720, 320)]) {
        tester.view.physicalSize = size;
        await tester.pumpWidget(
          bannerApp(events.stream, scale: 2, accessible: true),
        );
        events.add(bannerEvent('layout-${size.width}'));
        await tester.pumpAndSettle();
        final rect = tester.getRect(
          find.byKey(const ValueKey('foreground-notification')),
        );
        expect(rect.left, greaterThanOrEqualTo(12));
        expect(rect.right, lessThanOrEqualTo(size.width - 12));
        expect(rect.bottom, lessThan(size.height));
        expect(tester.takeException(), isNull);
      }
    },
  );

  testWidgets(
    'a duplicate does not extend the timer and rapid taps open only once',
    (tester) async {
      final events = StreamController<ForegroundNotification>.broadcast();
      addTearDown(events.close);
      var opens = 0;
      await tester.pumpWidget(bannerApp(events.stream, onOpen: (_) => opens++));
      events.add(bannerEvent('same'));
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 4));
      events.add(bannerEvent('same'));
      await tester.pump();
      await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();
      expect(find.byType(Dismissible), findsNothing);

      events.add(bannerEvent('next'));
      await tester.pumpAndSettle();
      final target = find.byKey(const ValueKey('open-notification-banner'));
      await tester.tap(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
      expect(opens, 1);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'a replacement survives an old dismissal and background events stay hidden',
    (tester) async {
      final events = StreamController<ForegroundNotification>.broadcast();
      addTearDown(events.close);
      await tester.pumpWidget(bannerApp(events.stream));
      events.add(bannerEvent('old'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('close-notification-banner')));
      await tester.pump(const Duration(milliseconds: 40));
      events.add(bannerEvent('replacement'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('message:replacement')), findsOneWidget);
      expect(tester.takeException(), isNull);

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      events.add(bannerEvent('background'));
      await tester.pump();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(find.byType(Dismissible), findsNothing);
      events.add(bannerEvent('resumed'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('message:resumed')), findsOneWidget);
    },
  );
}
