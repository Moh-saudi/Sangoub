import 'dart:async';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/notification_device_binding.dart';
import 'package:sangoub_customer_app/core/services/notification_presentation.dart';
import 'package:sangoub_customer_app/core/services/notification_tap_queue.dart';
import 'package:sangoub_customer_app/models/notification_tap.dart';

Future<void> settleNotifications() => Future<void>.delayed(Duration.zero);

void main() {
  test(
    'cold-start taps wait for the customer shell and duplicate native/local messages open once',
    () async {
      final queue = NotificationTapQueue();
      final opened = <String>[];
      const tap = NotificationTap(
        screen: 'store',
        targetId: 'store-1',
        messageId: 'message-1',
      );
      queue.add(tap);
      queue.add(NotificationTap.decode(tap.encode())!);
      await settleNotifications();
      expect(opened, isEmpty);
      queue.attach(Object(), (tap) async => opened.add(tap.targetId));
      await settleNotifications();
      queue.add(tap);
      await settleNotifications();
      expect(opened, ['store-1']);
    },
  );

  test(
    'background queue resumes, old shells cannot detach a newer shell, and logout drops pending taps',
    () async {
      final queue = NotificationTapQueue();
      final old = Object();
      final current = Object();
      final opened = <String>[];
      queue.attach(
        old,
        (_) async => fail('old shell must not receive queued taps'),
      );
      queue.setForeground(false);
      queue.add(const NotificationTap(screen: 'store', targetId: 'store-1'));
      queue.attach(current, (tap) async => opened.add(tap.targetId));
      queue.detach(old);
      queue.setForeground(true);
      await settleNotifications();
      expect(opened, ['store-1']);
      queue.detach(current);
      queue.add(
        const NotificationTap(screen: 'track', targetId: 'private-order'),
      );
      queue.clear();
      queue.attach(
        current,
        (_) async => fail('logout must discard pending private taps'),
      );
      await settleNotifications();
    },
  );

  test(
    'rapid repeated taps do not stack the same destination while it is opening',
    () async {
      final queue = NotificationTapQueue();
      final opening = Completer<void>();
      var opened = 0;
      queue.attach(Object(), (_) {
        opened++;
        return opening.future;
      });
      const tap = NotificationTap(screen: 'offers');
      queue.add(tap);
      queue.add(tap);
      await settleNotifications();
      expect(opened, 1);
      opening.complete();
      await settleNotifications();
      queue.add(tap);
      await settleNotifications();
      expect(opened, 2);
    },
  );

  test(
    'notification payloads preserve recipient identity and legacy order payloads',
    () {
      final remote = NotificationTap.fromData({
        'screen': 'track',
        'orderId': 'order-1',
        'userId': 'account-a',
      }, messageId: 'message-1');
      final decoded = NotificationTap.decode(remote.encode())!;
      expect(decoded.ownerId, 'account-a');
      expect(decoded.messageId, 'message-1');
      expect(decoded.targetId, 'order-1');
      expect(NotificationTap.decode('track|order-1')!.targetId, 'order-1');
      expect(NotificationTap.decode('order-legacy')!.screen, '');
      expect(NotificationTap.decode('{broken'), isNull);
      expect(
        NotificationTap.decode('{"v":9,"screen":"store","targetId":"id"}'),
        isNull,
      );
      expect(NotificationTap.decode('unknown|id'), isNull);
    },
  );

  test(
    'order and promotion channels use the bundled sound and private lock-screen visibility',
    () {
      final order = NotificationPresentation.details(type: 'operational');
      final offer = NotificationPresentation.details(type: 'promo');
      expect(order.android!.channelId, 'sangoub_orders_v1');
      expect(offer.android!.channelId, 'sangoub_offers_v1');
      expect(order.android!.importance, Importance.high);
      expect(offer.android!.importance, Importance.defaultImportance);
      expect(order.android!.visibility, NotificationVisibility.private);
      expect(
        (order.android!.sound as RawResourceAndroidNotificationSound).sound,
        'sangoub_chime',
      );
      expect(order.iOS!.sound, 'sangoub_chime.wav');
      expect(order.iOS!.presentSound, isTrue);
      expect(order.android!.icon, 'ic_stat_sangoub_notification');
    },
  );

  test(
    'token registration coalesces and a replaced account cannot keep an old generation',
    () async {
      final binding = NotificationDeviceBinding();
      final old = Completer<String?>();
      int? oldEpoch;
      final first = binding.sync('account-a', (epoch) {
        oldEpoch = epoch;
        return old.future;
      });
      expect(
        identical(
          first,
          binding.sync('account-a', (_) async => fail('must coalesce')),
        ),
        isTrue,
      );
      await settleNotifications();
      final next = binding.sync('account-b', (epoch) async {
        expect(binding.isCurrent('account-b', epoch), isTrue);
        return 'new-token';
      });
      expect(binding.isCurrent('account-a', oldEpoch!), isFalse);
      old.complete(null);
      await first;
      expect(await next, 'new-token');
    },
  );

  test(
    'old token deletion finishes before a new account can get/register its token',
    () async {
      final binding = NotificationDeviceBinding();
      final deleting = Completer<void>();
      final operations = <String>[];
      final logout = binding.serialize(() async {
        operations.add('delete');
        await deleting.future;
        operations.add('deleted');
      });
      binding.clear();
      final login = binding.sync('new-account', (_) async {
        operations.add('register-new');
        return 'new-token';
      });
      await settleNotifications();
      expect(operations, ['delete']);
      deleting.complete();
      await logout;
      await login;
      expect(operations, ['delete', 'deleted', 'register-new']);
    },
  );

  test('failed token work does not poison later registration', () async {
    final binding = NotificationDeviceBinding();
    await expectLater(
      binding.serialize<void>(() async => throw Exception('offline')),
      throwsException,
    );
    expect(
      await binding.sync('account-a', (_) async => 'registered'),
      'registered',
    );
  });
}
