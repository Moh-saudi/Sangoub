import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/user_model.dart';
import 'package:sangoub_customer_app/providers/auth_provider.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:sangoub_customer_app/providers/customer_shell_controller.dart';
import 'package:sangoub_customer_app/providers/notification_inbox_provider.dart';
import 'package:sangoub_customer_app/screens/client/notification_inbox_screen.dart';
import 'bundled_fonts.dart';
import 'notification_inbox_provider_test.dart' show inboxResponse;

class _InboxAuth extends Fake with ChangeNotifier implements AuthProvider {
  @override
  bool get isCourierMode => false;
  @override
  bool get isMerchantAccount => false;

  @override
  UserModel? get currentUser => null;
}

Widget inboxApp(
  NotificationInboxProvider inbox, {
  double scale = 1,
  VoidCallback? onLogin,
}) => MultiProvider(
  providers: [
    ChangeNotifierProvider.value(value: inbox),
    ChangeNotifierProvider<AuthProvider>(create: (_) => _InboxAuth()),
    ChangeNotifierProvider(create: (_) => CartProvider()),
    Provider(create: (_) => CustomerShellController()),
  ],
  child: MaterialApp(
    theme: AppTheme.lightTheme,
    builder: (context, page) => Directionality(
      textDirection: TextDirection.rtl,
      child: MediaQuery(
        data: MediaQuery.of(
          context,
        ).copyWith(textScaler: TextScaler.linear(scale)),
        child: page!,
      ),
    ),
    home: NotificationInboxScreen(onLogin: onLogin),
  ),
);

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets(
    'guest sees a clear login action without a protected inbox request',
    (tester) async {
      var requests = 0;
      var logins = 0;
      final inbox = NotificationInboxProvider(
        load: () async {
          requests++;
          return inboxResponse();
        },
        saveRead: (_, {all = false}) async {},
      );
      addTearDown(inbox.dispose);
      await tester.pumpWidget(inboxApp(inbox, onLogin: () => logins++));
      await tester.pumpAndSettle();
      expect(find.text('لا توجد إشعارات حتى الآن'), findsOneWidget);
      await tester.tap(find.text('تسجيل الدخول'));
      expect(logins, 1);
      expect(requests, 0);
      expect(find.byTooltip('قراءة الكل'), findsNothing);
    },
  );

  testWidgets(
    'row and global count change only after read-all is acknowledged',
    (tester) async {
      final save = Completer<void>();
      var read = false;
      var writes = 0;
      final inbox = NotificationInboxProvider(
        load: () async => inboxResponse(count: read ? 0 : 2, read: read),
        saveRead: (_, {all = false}) {
          writes++;
          return save.future;
        },
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      await tester.pumpWidget(inboxApp(inbox));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('unread-notification-1')),
        findsOneWidget,
      );
      expect(find.text('2'), findsOneWidget);
      await tester.tap(find.byTooltip('قراءة الكل'));
      await tester.pump();
      expect(inbox.unreadCount, 2);
      expect(
        find.byKey(const ValueKey('unread-notification-1')),
        findsOneWidget,
      );
      read = true;
      save.complete();
      await tester.pumpAndSettle();
      expect(writes, 1);
      expect(inbox.unreadCount, 0);
      expect(find.byKey(const ValueKey('unread-notification-1')), findsNothing);
      expect(find.byTooltip('قراءة الكل'), findsNothing);
      expect(find.text('2'), findsNothing);
    },
  );

  testWidgets(
    'groups recent messages and filters unread rows without marking them read',
    (tester) async {
      final today = DateTime.now();
      final yesterday = DateTime(today.year, today.month, today.day - 1);
      var writes = 0;
      final inbox = NotificationInboxProvider(
        load: () async => {
          'unreadCount': 1,
          'notifications': [
            {
              'id': 'new-order',
              'title': 'تم تأكيد طلبك بنجاح #SNG-ABC123',
              'is_read': false,
              'type': 'operational',
              'data': {'order_id': 'old-order-id'},
              'created_at': today.toIso8601String(),
            },
            {
              'id': 'previous-message',
              'title': 'تم تسليم طلبك بنجاح 🎉',
              'body': 'طلب رقم SG-123456',
              'is_read': true,
              'type': 'order',
              'target_screen': 'home',
              'data': {'orderId': 'old-order-id', 'status': 'delivered'},
              'created_at': yesterday.toIso8601String(),
            },
          ],
        },
        saveRead: (_, {all = false}) async => writes++,
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await tester.pumpWidget(inboxApp(inbox));
      await tester.pumpAndSettle();

      expect(find.text('اليوم'), findsOneWidget);
      expect(find.text('أمس'), findsOneWidget);
      final orderIcon = find.byIcon(Icons.receipt_long_outlined);
      final deliveredIcon = find.byIcon(Icons.task_alt_rounded);
      final chevron = find.byIcon(Icons.chevron_left_rounded);
      expect(orderIcon, findsOneWidget);
      expect(deliveredIcon, findsOneWidget);
      expect(chevron, findsNWidgets(2));
      expect(tester.getSize(orderIcon), const Size.square(23));
      expect(tester.getSize(deliveredIcon), const Size.square(23));
      expect(tester.getSize(chevron.first), const Size.square(16));
      expect(
        tester.getCenter(chevron.first).dy,
        tester.getCenter(orderIcon).dy,
      );
      expect(
        tester.getSize(find.byKey(const ValueKey('unread-new-order'))),
        const Size.square(9),
      );
      expect(find.text('#SNG-ABC123'), findsOneWidget);
      expect(find.text('تم تسليم طلبك'), findsOneWidget);
      await tester.tap(find.text('غير المقروءة'));
      await tester.pumpAndSettle();
      expect(find.text('تم استلام طلبك'), findsOneWidget);
      expect(find.text('تم تسليم طلبك'), findsNothing);
      expect(find.text('أمس'), findsNothing);
      expect(writes, 0);
      expect(inbox.unreadCount, 1);
      await tester.tap(find.text('الكل'));
      await tester.pumpAndSettle();
      expect(find.text('تم تسليم طلبك'), findsOneWidget);
    },
  );

  testWidgets('reveals older notifications only on request and ends the list', (
    tester,
  ) async {
    final inbox = NotificationInboxProvider(
      load: () async => {
        'unreadCount': 23,
        'notifications': List.generate(23, (index) {
          return {
            'id': 'notice-$index',
            'title': 'الإشعار ${index + 1}',
            'is_read': false,
          };
        }),
      },
      saveRead: (_, {all = false}) async {},
    );
    addTearDown(inbox.dispose);
    inbox.setAccount('account-a');
    await tester.pumpWidget(inboxApp(inbox));
    await tester.pumpAndSettle();

    final showOlder = find.text('عرض إشعارات أقدم');
    final end = find.text('نهاية القائمة');
    await tester.scrollUntilVisible(showOlder, 330);
    expect(find.text('الإشعار 20'), findsOneWidget);
    expect(find.text('الإشعار 21'), findsNothing);
    expect(end, findsNothing);

    await tester.tap(showOlder);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(end, 260);
    expect(find.text('الإشعار 23'), findsOneWidget);
    expect(showOlder, findsNothing);

    await tester.tap(find.text('غير المقروءة'));
    await tester.pumpAndSettle();
    expect(find.text('الإشعار 1').hitTestable(), findsOneWidget);
    await tester.scrollUntilVisible(showOlder, 330);
    expect(find.text('الإشعار 21'), findsNothing);
  });

  testWidgets(
    'failed refresh keeps the last messages visible and offers retry',
    (tester) async {
      var fail = false;
      final inbox = NotificationInboxProvider(
        load: () async {
          if (fail) throw Exception('offline');
          return inboxResponse();
        },
        saveRead: (_, {all = false}) async {},
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      await tester.pumpWidget(inboxApp(inbox));
      await tester.pumpAndSettle();
      fail = true;
      await inbox.refresh();
      await tester.pumpAndSettle();
      expect(find.text('رسالة اختبار معزولة'), findsOneWidget);
      expect(
        find.text('تعذر التحديث. نعرض آخر إشعارات متاحة.'),
        findsOneWidget,
      );
      expect(find.text('لا توجد إشعارات حتى الآن'), findsNothing);
      fail = false;
      await tester.tap(find.text('إعادة المحاولة'));
      await tester.pumpAndSettle();
      expect(find.text('تعذر التحديث. نعرض آخر إشعارات متاحة.'), findsNothing);
    },
  );

  testWidgets(
    'inbox fits 320px and large text, and hides old messages after logout',
    (tester) async {
      tester.view.physicalSize = const Size(320, 720);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final inbox = NotificationInboxProvider(
        load: () async => inboxResponse(),
        saveRead: (_, {all = false}) async {},
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      await tester.pumpWidget(inboxApp(inbox, scale: 2));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      inbox.setAccount(null);
      await tester.pumpAndSettle();
      expect(find.text('رسالة اختبار معزولة'), findsNothing);
      expect(find.text('تسجيل الدخول'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
