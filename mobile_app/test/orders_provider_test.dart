import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/order_model.dart';
import 'package:sangoub_customer_app/providers/orders_provider.dart';

OrderModel storedOrder(
  String id,
  String owner, {
  int? rating,
  String created = '2026-11-19T09:00:00Z',
}) => OrderModel.fromMap({
  'id': id,
  'customer_id': owner,
  'status': 'delivered',
  'customerRating': rating,
  'createdAt': created,
});

void main() {
  test(
    'coalesces refreshes and only exposes the current account orders, newest first',
    () async {
      var loads = 0;
      final pending = Completer<List<OrderModel>>();
      final provider = OrdersProvider(
        ownerId: () => 'a',
        loadOrders: () {
          loads++;
          return pending.future;
        },
      );
      addTearDown(provider.dispose);
      final first = provider.refreshOrders();
      final second = provider.refreshOrders();
      expect(provider.hasLoaded, isFalse);
      expect(identical(first, second), isTrue);
      await Future<void>.delayed(Duration.zero);
      expect(loads, 1);
      expect(provider.isLoading, isTrue);
      pending.complete([
        storedOrder('old', 'a', created: '2026-01-01T09:00:00Z'),
        storedOrder('other', 'b'),
        storedOrder('new', 'a'),
      ]);
      await first;
      expect(provider.orders.map((o) => o.id), ['new', 'old']);
      expect(provider.isLoading, isFalse);
      expect(provider.hasLoaded, isTrue);
    },
  );

  test(
    'late responses from a previous account cannot populate or stop the new refresh',
    () async {
      String? owner = 'a';
      final a = Completer<List<OrderModel>>();
      final b = Completer<List<OrderModel>>();
      final provider = OrdersProvider(
        ownerId: () => owner,
        loadOrders: () => owner == 'a' ? a.future : b.future,
      );
      addTearDown(provider.dispose);
      final first = provider.refreshOrders();
      await Future<void>.delayed(Duration.zero);
      owner = 'b';
      final second = provider.refreshOrders();
      await Future<void>.delayed(Duration.zero);
      a.complete([storedOrder('a-private', 'a')]);
      await first;
      expect(provider.orders, isEmpty);
      expect(provider.isLoading, isTrue);
      b.complete([storedOrder('b-private', 'b')]);
      await second;
      expect(provider.orders.single.id, 'b-private');
      owner = null;
      expect(provider.orders, isEmpty);
      await provider.refreshOrders();
      expect(provider.orders, isEmpty);
    },
  );

  test(
    'refresh errors preserve loaded records and clear after recovery',
    () async {
      var fail = false;
      final provider = OrdersProvider(
        ownerId: () => 'a',
        loadOrders: () async {
          if (fail) throw Exception('offline');
          return [storedOrder('one', 'a')];
        },
      );
      addTearDown(provider.dispose);
      await provider.refreshOrders();
      fail = true;
      await provider.refreshOrders();
      expect(provider.orders.single.id, 'one');
      // A raw error is shown to the customer as a plain message.
      expect(provider.errorMessage, 'تعذر تحميل الطلبات حالياً.');
      expect(provider.isLoading, isFalse);
      fail = false;
      await provider.refreshOrders();
      expect(provider.errorMessage, isNull);
    },
  );

  test(
    'ratings change only after acknowledgement, with duplicate taps suppressed',
    () async {
      final saved = Completer<int>();
      var writes = 0;
      final provider = OrdersProvider(
        ownerId: () => 'a',
        loadOrders: () async => [storedOrder('one', 'a')],
        saveRating: (_, _) {
          writes++;
          return saved.future;
        },
      );
      addTearDown(provider.dispose);
      await provider.refreshOrders();
      final pending = provider.rateOrder('one', 5);
      await provider.rateOrder('one', 2);
      expect(writes, 1);
      expect(provider.orders.single.customerRating, isNull);
      expect(provider.savingRatings, {'one'});
      saved.complete(5);
      await pending;
      expect(provider.orders.single.customerRating, 5);
      expect(provider.savingRatings, isEmpty);
    },
  );

  test(
    'failed and mismatched rating acknowledgements preserve the stored rating',
    () async {
      for (final badReply in [true, false]) {
        final provider = OrdersProvider(
          ownerId: () => 'a',
          loadOrders: () async => [storedOrder('one', 'a', rating: 3)],
          saveRating: (_, _) async {
            if (badReply) throw Exception('offline');
            return 2;
          },
        );
        await provider.refreshOrders();
        await expectLater(provider.rateOrder('one', 5), throwsA(anything));
        expect(provider.orders.single.customerRating, 3);
        expect(provider.savingRatings, isEmpty);
        provider.dispose();
      }
    },
  );

  test(
    'an older overlapping list response cannot erase a confirmed rating',
    () async {
      var calls = 0;
      final refresh = Completer<List<OrderModel>>();
      final provider = OrdersProvider(
        ownerId: () => 'a',
        loadOrders: () async =>
            ++calls == 1 ? [storedOrder('one', 'a')] : refresh.future,
        saveRating: (_, rating) async => rating,
      );
      addTearDown(provider.dispose);
      await provider.refreshOrders();
      final pending = provider.refreshOrders();
      await Future<void>.delayed(Duration.zero);
      await provider.rateOrder('one', 5);
      refresh.complete([storedOrder('one', 'a')]);
      await pending;
      expect(provider.orders.single.customerRating, 5);
    },
  );

  test('a rating response arriving after sign out is discarded', () async {
    String? owner = 'a';
    final saved = Completer<int>();
    final provider = OrdersProvider(
      ownerId: () => owner,
      loadOrders: () async => [storedOrder('one', 'a')],
      saveRating: (_, _) => saved.future,
    );
    addTearDown(provider.dispose);
    await provider.refreshOrders();
    final pending = provider.rateOrder('one', 5);
    owner = null;
    provider.resetForAccountChange();
    saved.complete(5);
    await pending;
    expect(provider.orders, isEmpty);
    expect(provider.savingRatings, isEmpty);
  });
}
