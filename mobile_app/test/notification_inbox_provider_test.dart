import 'dart:async';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/customer_notification.dart';
import 'package:sangoub_customer_app/providers/notification_inbox_provider.dart';

Map<String, dynamic> inboxResponse({
  int count = 2,
  bool read = false,
  String title = 'رسالة اختبار معزولة',
}) => {
  'ok': true,
  'unreadCount': count,
  'notifications': [
    {
      'id': 'notification-1',
      'title': title,
      'body': 'تفاصيل اختبار معزول',
      'is_read': read,
      'target_screen': 'track',
      'data': {'orderId': 'order-1'},
      'created_at': '2026-11-19T10:00:00Z',
    },
  ],
};

Future<void> flushInbox() async {
  for (var index = 0; index < 4; index++) {
    await Future<void>.delayed(Duration.zero);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'old order metadata routes to tracking and preserves explicit targets',
    () {
      final data = <String, dynamic>{
        'id': 'notice',
        'is_read': false,
        'data': {'order_id': 'order-a', 'targetId': 'product-b'},
      };
      final legacy = CustomerNotification.fromMap(data);
      expect(legacy.targetScreen, 'track');
      expect(legacy.targetId, 'order-a');

      final product = CustomerNotification.fromMap({
        ...data,
        'target_screen': 'product',
      });
      expect(product.targetScreen, 'product');
      expect(product.targetId, 'product-b');
    },
  );

  test('guests make no inbox or read requests', () async {
    var calls = 0;
    final inbox = NotificationInboxProvider(
      load: () async {
        calls++;
        return inboxResponse();
      },
      saveRead: (_, {all = false}) async {
        calls++;
      },
    );
    addTearDown(inbox.dispose);
    await inbox.refresh();
    await inbox.markRead('', all: true);
    expect(calls, 0);
    expect(inbox.unreadCount, 0);
    expect(inbox.notifications, isEmpty);
  });

  test(
    'duplicate order events share unread state and preserve other stages and payment',
    () async {
      final records = [
        (id: 'paid', title: 'تم سداد وتأكيد طلبك', screen: 'orders'),
        (id: 'new', title: 'تم تأكيد طلبك بنجاح', screen: 'track'),
        (id: 'old', title: 'تم استلام طلبك بنجاح!', screen: 'home'),
        (id: 'preparing', title: 'طلبك قيد التجهيز الآن', screen: 'home'),
      ];
      final saved = <String>{};
      var failOld = true;
      final inbox = NotificationInboxProvider(
        load: () async => {
          'unreadCount': records.length - saved.length,
          'notifications': [
            for (final record in records)
              {
                'id': record.id,
                'title': record.title,
                'type': 'order',
                'is_read': saved.contains(record.id),
                'target_screen': record.screen,
                'data': {'orderId': 'order-a'},
              },
          ],
        },
        saveRead: (id, {all = false}) async {
          if (id == 'old' && failOld) throw StateError('temporary failure');
          expect(saved.add(id), isTrue);
        },
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      final stages = inbox.notifications.map((notice) => notice.orderStage);
      expect(stages, [
        null,
        CustomerOrderStage.received,
        CustomerOrderStage.preparing,
      ]);
      expect(inbox.notifications.last.targetScreen, 'track');
      expect(inbox.unreadCount, 3);
      await expectLater(inbox.markRead('new'), throwsException);
      expect(saved, {'new'});
      expect(inbox.notifications[1].isRead, isFalse);
      expect(inbox.unreadCount, 3);
      failOld = false;
      await inbox.markRead('new');
      expect(saved, {'new', 'old'});
      expect(inbox.notifications[1].isRead, isTrue);
      expect(inbox.unreadCount, 2);
    },
  );

  test(
    'count comes from the server, not from the limited inbox list',
    () async {
      var calls = 0;
      final inbox = NotificationInboxProvider(
        load: () async {
          calls++;
          return inboxResponse(count: 150);
        },
        saveRead: (_, {all = false}) async {},
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      expect(calls, 1);
      expect(inbox.unreadCount, 150);
      expect(inbox.notifications.single.targetId, 'order-1');
      expect(inbox.notifications.single.targetScreen, 'track');
      expect(inbox.hasLoaded, isTrue);
    },
  );

  test(
    'refresh requests coalesce and old account replies never replace the new account',
    () async {
      final loads = <Completer<Map<String, dynamic>>>[];
      final inbox = NotificationInboxProvider(
        load: () {
          final load = Completer<Map<String, dynamic>>();
          loads.add(load);
          return load.future;
        },
        saveRead: (_, {all = false}) async {},
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      final first = inbox.refresh();
      expect(identical(first, inbox.refresh()), isTrue);
      await flushInbox();
      expect(loads.length, 1);
      inbox.setAccount('account-b');
      final second = inbox.refresh();
      loads[1].complete(inboxResponse(count: 3, title: 'رسالة الحساب الثاني'));
      await second;
      loads[0].complete(inboxResponse(count: 99, title: 'رسالة الحساب السابق'));
      await first;
      expect(inbox.unreadCount, 3);
      expect(inbox.notifications.single.title, 'رسالة الحساب الثاني');
      inbox.setAccount(null);
      expect(inbox.notifications, isEmpty);
      expect(inbox.unreadCount, 0);
      await flushInbox();
      expect(loads.length, 2);
    },
  );

  test(
    'single read waits for acknowledgement and repeated taps save once',
    () async {
      final saved = Completer<void>();
      var calls = 0;
      var read = false;
      final inbox = NotificationInboxProvider(
        load: () async => inboxResponse(count: read ? 1 : 2, read: read),
        saveRead: (_, {all = false}) {
          calls++;
          return saved.future;
        },
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      final request = inbox.markRead('notification-1');
      expect(identical(request, inbox.markRead('notification-1')), isTrue);
      expect(inbox.unreadCount, 2);
      expect(inbox.notifications.single.isRead, isFalse);
      read = true;
      saved.complete();
      await request;
      await flushInbox();
      expect(calls, 1);
      expect(inbox.unreadCount, 1);
      expect(inbox.notifications.single.isRead, isTrue);
      expect(inbox.isUpdating, isFalse);
    },
  );

  test(
    'failed read preserves unread state and a synchronous failure can be retried',
    () async {
      var fail = true;
      var calls = 0;
      final inbox = NotificationInboxProvider(
        load: () async => inboxResponse(),
        saveRead: (_, {all = false}) {
          calls++;
          if (fail) throw Exception('offline');
          return Future.value();
        },
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      await expectLater(inbox.markRead('notification-1'), throwsException);
      expect(inbox.unreadCount, 2);
      expect(inbox.notifications.single.isRead, isFalse);
      expect(inbox.isUpdating, isFalse);
      fail = false;
      await inbox.markRead('notification-1');
      expect(calls, 2);
    },
  );

  test(
    'a list started before a read acknowledgement cannot restore an unread badge',
    () async {
      final stale = Completer<Map<String, dynamic>>();
      final newest = Completer<Map<String, dynamic>>();
      var calls = 0;
      final inbox = NotificationInboxProvider(
        load: () {
          calls++;
          return calls == 1
              ? Future.value(inboxResponse(count: 1))
              : calls == 2
              ? stale.future
              : newest.future;
        },
        saveRead: (_, {all = false}) async {},
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      final refresh = inbox.refresh();
      await inbox.markRead('notification-1');
      expect(inbox.unreadCount, 0);
      stale.complete(inboxResponse(count: 1));
      await refresh;
      expect(inbox.unreadCount, 0);
      expect(inbox.notifications.single.isRead, isTrue);
      expect(calls, 3);
      newest.complete(inboxResponse(count: 0, read: true));
      await flushInbox();
      expect(inbox.unreadCount, 0);
    },
  );

  test('read-all confirms all rows and the count', () async {
    var read = false;
    final saving = Completer<void>();
    final inbox = NotificationInboxProvider(
      load: () async => inboxResponse(count: read ? 0 : 150, read: read),
      saveRead: (_, {all = false}) {
        expect(all, isTrue);
        return saving.future;
      },
    );
    addTearDown(inbox.dispose);
    inbox.setAccount('account-a');
    await inbox.refresh();
    final request = inbox.markRead('', all: true);
    expect(inbox.unreadCount, 150);
    read = true;
    saving.complete();
    await request;
    await flushInbox();
    expect(inbox.unreadCount, 0);
    expect(inbox.notifications.every((item) => item.isRead), isTrue);
    inbox.setAccount(null);
    expect(inbox.notifications, isEmpty);
  });

  test(
    'network and malformed responses preserve cached notifications and recover',
    () async {
      var mode = 0;
      final inbox = NotificationInboxProvider(
        load: () {
          if (mode == 1) throw Exception('offline');
          return Future.value(mode == 2 ? {'unreadCount': 0} : inboxResponse());
        },
        saveRead: (_, {all = false}) async {},
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      for (final failure in [1, 2]) {
        mode = failure;
        await inbox.refresh();
        expect(inbox.unreadCount, 2);
        expect(inbox.notifications, hasLength(1));
        expect(inbox.errorMessage, isNotNull);
        expect(inbox.isLoading, isFalse);
      }
      mode = 0;
      await inbox.refresh();
      expect(inbox.errorMessage, isNull);
    },
  );

  test(
    'a pending read from the previous account cannot modify the next account',
    () async {
      final save = Completer<void>();
      var secondAccount = false;
      final inbox = NotificationInboxProvider(
        load: () async => inboxResponse(
          count: secondAccount ? 4 : 2,
          title: secondAccount ? 'حساب ثان' : 'حساب أول',
        ),
        saveRead: (_, {all = false}) => save.future,
      );
      addTearDown(inbox.dispose);
      inbox.setAccount('account-a');
      await inbox.refresh();
      final pending = inbox.markRead('notification-1');
      secondAccount = true;
      inbox.setAccount('account-b');
      await inbox.refresh();
      save.complete();
      await pending;
      expect(inbox.unreadCount, 4);
      expect(inbox.notifications.single.isRead, isFalse);
      expect(inbox.notifications.single.title, 'حساب ثان');
      expect(inbox.isUpdating, isFalse);
    },
  );

  test(
    'FCM invalidations are queued during a load, paused in background and stopped on disposal',
    () async {
      final events = StreamController<void>.broadcast();
      final first = Completer<Map<String, dynamic>>();
      var calls = 0;
      final inbox = NotificationInboxProvider(
        load: () {
          calls++;
          return calls == 1 ? first.future : Future.value(inboxResponse());
        },
        saveRead: (_, {all = false}) async {},
        changes: events.stream,
      );
      inbox.setAccount('account-a');
      await flushInbox();
      events.add(null);
      events.add(null);
      await flushInbox();
      expect(calls, 1);
      first.complete(inboxResponse());
      await flushInbox();
      expect(calls, 2);
      inbox.didChangeAppLifecycleState(AppLifecycleState.paused);
      events.add(null);
      await flushInbox();
      expect(calls, 2);
      inbox.didChangeAppLifecycleState(AppLifecycleState.resumed);
      await flushInbox();
      expect(calls, 3);
      inbox.dispose();
      events.add(null);
      await flushInbox();
      expect(calls, 3);
      await events.close();
    },
  );

  test('invalid inbox data does not silently become an empty inbox', () {
    expect(
      () => NotificationInboxSnapshot.fromMap({
        'notifications': [],
        'unreadCount': -1,
      }),
      throwsFormatException,
    );
    expect(
      () => NotificationInboxSnapshot.fromMap({
        'notifications': [{}],
        'unreadCount': 1,
      }),
      throwsFormatException,
    );
  });
}
