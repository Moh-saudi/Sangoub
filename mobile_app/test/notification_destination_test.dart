import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/notification_destination.dart';
import 'package:sangoub_customer_app/models/notification_tap.dart';

void main() {
  test(
    'store and product notification IDs are never interpreted as orders',
    () {
      expect(
        NotificationDestination.resolve(
          'store',
          'store-1',
          legacyOrder: true,
        ).kind,
        NotificationDestinationKind.store,
      );
      expect(
        NotificationDestination.resolve(
          'product',
          'product-1',
          legacyOrder: true,
        ).kind,
        NotificationDestinationKind.product,
      );
      expect(
        NotificationDestination.resolve('track', 'order-1').kind,
        NotificationDestinationKind.order,
      );
      expect(
        NotificationDestination.resolve('orders', 'order-1').id,
        'order-1',
      );
    },
  );

  test(
    'offers open without an entity ID but incomplete or unknown targets do not navigate',
    () {
      expect(
        NotificationDestination.resolve('offers', null).kind,
        NotificationDestinationKind.offers,
      );
      for (final screen in [
        'store',
        'product',
        'orders',
        'track',
        'home',
        'https://untrusted.invalid',
      ]) {
        expect(
          NotificationDestination.resolve(screen, '').kind,
          NotificationDestinationKind.none,
        );
      }
      expect(
        NotificationDestination.resolve(
          'unknown',
          'store-1',
          legacyOrder: true,
        ).kind,
        NotificationDestinationKind.none,
      );
    },
  );

  test('legacy order-only local payloads require explicit legacy handling', () {
    expect(
      NotificationDestination.resolve('', 'order-1').kind,
      NotificationDestinationKind.none,
    );
    expect(
      NotificationDestination.resolve('', 'order-1', legacyOrder: true).kind,
      NotificationDestinationKind.order,
    );
  });

  test('an app update notification opens the store and needs no id', () {
    expect(
      NotificationDestination.resolve('app_update', null).kind,
      NotificationDestinationKind.appUpdate,
    );
    expect(
      NotificationTap.fromData(const {'screen': 'app_update'}).isSupported,
      isTrue,
    );
  });

  test('a courier notification opens the courier order or the tasks', () {
    final order = NotificationDestination.resolve('courier-tasks', 'order-1');
    expect(order.kind, NotificationDestinationKind.courierTask);
    expect(order.id, 'order-1');
    expect(NotificationDestination.resolve('courier-tasks', '').id, isNull);
    expect(
      NotificationTap.fromData({
        'screen': 'courier-tasks',
        'targetId': 'order-1',
        'userId': 'c1',
      }).isSupported,
      isTrue,
    );
  });

  test('a tap passed on by the iPhone app opens its target once', () {
    final tap = NotificationTap.fromNative({
      'gcm.message_id': 'm1',
      'screen': 'offers',
      'userId': 'account-a',
    })!;
    expect(tap.screen, 'offers');
    expect(tap.ownerId, 'account-a');
    // The same key as the messaging plugin's report, so it opens once.
    expect(
      tap.key,
      NotificationTap.fromData({'screen': 'offers'}, messageId: 'm1').key,
    );
    expect(NotificationTap.fromNative(null), isNull);
  });
}
