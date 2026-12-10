import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/order_model.dart';
import 'package:sangoub_customer_app/models/order_tracking_state.dart';

void main() {
  test(
    'offline and stale courier positions are not presented as current locations',
    () {
      final now = DateTime.utc(2026, 11, 19, 9);
      final data = <String, dynamic>{
        'active': true,
        'updatedAt': now.toIso8601String(),
        'coordinates': {'latitude': 30.1, 'longitude': 31.2},
      };
      expect(freshCourierPoint(data, now: now)?.latitude, 30.1);
      expect(freshCourierPoint({...data, 'active': false}, now: now), isNull);
      expect(
        freshCourierPoint({
          ...data,
          'updatedAt': now
              .subtract(const Duration(minutes: 6))
              .toIso8601String(),
        }, now: now),
        isNull,
      );
      expect(freshCourierPoint({...data, 'updatedAt': null}, now: now), isNull);
      expect(
        freshCourierPoint({
          ...data,
          'updatedAt': now.add(const Duration(hours: 1)).toIso8601String(),
        }, now: now),
        isNull,
      );
      expect(
        freshCourierPoint({
          ...data,
          'coordinates': {'latitude': 120, 'longitude': 31.2},
        }, now: now),
        isNull,
      );
    },
  );
  OrderModel order({
    String status = 'received',
    String method = 'cash',
    String payment = 'pending',
    bool collected = false,
  }) => OrderModel.fromMap({
    'status': status,
    'payment_method': method,
    'payment_status': payment,
    'courier_checklist': {'collectedPayment': collected},
  });

  test('backend status aliases map to the same four stages as the web', () {
    for (final raw in ['received', 'pending', 'accepted']) {
      expect(order(status: raw).trackingStage, 0);
    }
    for (final raw in ['preparing', 'ready', 'ready_for_pickup', 'assigned']) {
      expect(order(status: raw).trackingStage, 1);
      expect(order(status: raw).showDeliveryOtp, isTrue);
    }
    for (final raw in [
      'with_courier',
      'picked_up',
      'on_the_way',
      'delivering',
      ' outForDelivery ',
    ]) {
      expect(order(status: raw).trackingStage, 2);
    }
    expect(order(status: 'completed').trackingStage, 3);
    expect(order(status: 'cancelled').trackingStage, -1);
  });

  test('delivery completion never implies payment success', () {
    for (final method in [
      'cash',
      'geidea',
      'card',
      'instapay',
      'vodafone_cash',
    ]) {
      expect(
        order(status: 'delivered', method: method).isPaymentConfirmed,
        isFalse,
      );
      expect(
        order(status: 'delivered', method: method).showDeliveryOtp,
        isFalse,
      );
      expect(
        order(status: 'delivered', method: method).canResumeCardPayment,
        isFalse,
      );
      expect(order(method: method, payment: 'paid').isPaymentConfirmed, isTrue);
    }
    expect(order(collected: true).isPaymentConfirmed, isTrue);
    expect(
      order(method: 'geidea', collected: true).isPaymentConfirmed,
      isFalse,
    );
    expect(
      order(method: 'instapay', collected: true).isPaymentConfirmed,
      isFalse,
    );
    expect(
      order(collected: true, payment: 'refunded').isPaymentConfirmed,
      isFalse,
    );
    expect(order(method: 'geidea').canResumeCardPayment, isTrue);
    expect(
      order(method: 'geidea', payment: 'paid').canResumeCardPayment,
      isFalse,
    );
    expect(
      order(status: 'cancelled', method: 'geidea').canResumeCardPayment,
      isFalse,
    );
  });

  test('only the last recorded store pickup advances the courier icon', () {
    OrderModel pickup(List<String> pickups, {String? courier = 'courier-1'}) =>
        OrderModel.fromMap({
          'status': 'ready',
          'store_ids': ['one', 'two'],
          'courier_id': courier,
          'picked_up_store_ids': pickups,
        });
    expect(pickup([]).trackingStage, 1);
    expect(pickup(['one']).trackingStage, 1);
    expect(pickup(['one', 'two'], courier: null).trackingStage, 1);
    final collected = pickup(['one', 'two']);
    expect(collected.copyWith().trackingStage, 2);
    expect(collected.trackingTitle, 'استلمه المندوب');
    expect(collected.status, OrderStatus.ready);
    expect(collected.copyWith(status: OrderStatus.delivered).trackingStage, 3);
  });
}
