import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sangoub_customer_app/core/services/customer_order_feed.dart';
import 'package:sangoub_customer_app/models/order_model.dart';
import 'package:sangoub_customer_app/models/order_tracking_state.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

const ownerId = '11111111-1111-1111-1111-111111111111';
const orderId = '22222222-2222-2222-2222-222222222222';
const courierId = '33333333-3333-3333-3333-333333333333';

http.Response jsonResponse(Object? value, {int status = 200}) => http.Response(
  jsonEncode(value),
  status,
  headers: const {'content-type': 'application/json'},
);

CustomerOrderFeed feed(http.Response Function(http.Request) handle) {
  final client = SupabaseClient(
    'https://unit.invalid',
    'unit-public-key',
    httpClient: MockClient((request) async {
      final response = handle(request);
      return http.Response.bytes(
        response.bodyBytes,
        response.statusCode,
        headers: response.headers,
        request: request,
      );
    }),
  );
  addTearDown(client.dispose);
  return CustomerOrderFeed(client);
}

Map<String, Object?> orderRow(String status) => {
  'id': orderId,
  'customer_id': ownerId,
  'store_id': 'store',
  'order_number': 'SG-1234',
  'status': status,
  'courier_id': courierId,
  'total_amount': 193.4,
  'payment_method': 'geidea',
  'payment_status': status == 'delivered' ? 'paid' : 'pending',
  'delivery_address': 'عنوان التوصيل المحفوظ',
  'notes': 'ملاحظات [RATING:4]',
  'stores': {'name': 'متجر', 'logo_url': 'https://media.example/store.png'},
  'order_items': [
    {
      'id': 'one',
      'product_id': 'product',
      'product_name': 'صنف',
      'price': 30,
      'extra_price': 5,
      'quantity': 2,
      'selected_options': {'الحجم': 'صغير'},
      'product': {'image_url': 'https://media.example/product.png'},
    },
  ],
};

void main() {
  test(
    'reads owner-filtered history and preserves the saved order details',
    () async {
      final source = feed((request) {
        expect(request.method, 'GET');
        expect(request.url.path, '/rest/v1/orders');
        expect(request.url.queryParameters['customer_id'], 'eq.$ownerId');
        expect(
          request.url.queryParameters['order'],
          'created_at.desc.nullslast',
        );
        expect(request.url.queryParameters['limit'], '100');
        return jsonResponse([orderRow('delivered')]);
      });
      final order = (await source.load(ownerId)).single;
      expect(order.total, 193.4);
      expect(order.customerRating, 4);
      expect(order.ministryName, 'عنوان التوصيل المحفوظ');
      expect(order.storeLogoUrl, 'https://media.example/store.png');
      expect(order.items.single.storeId, 'store');
      expect(order.items.single.imageUrl, 'https://media.example/product.png');
      expect(order.items.single.selectedOptions, {'الحجم': 'صغير'});
      expect(order.isPaymentConfirmed, isTrue);
    },
  );

  test('distinguishes no orders from invalid data or another owner', () async {
    var rows = <Object>[];
    final source = feed((_) => jsonResponse(rows));
    expect(await source.load(ownerId), isEmpty);
    rows = [orderRow('ready')..['customer_id'] = 'another-owner'];
    await expectLater(source.load(ownerId), throwsFormatException);
    rows = [orderRow('ready')..remove('order_items')];
    await expectLater(source.load(ownerId), throwsFormatException);
    rows = [orderRow('ready')..['id'] = courierId];
    await expectLater(source.find(ownerId, orderId), throwsFormatException);
  });

  test(
    'legacy production can open an order before the receipt flag migration',
    () async {
      final selections = <String>[];
      final source = feed((request) {
        if (request.url.path == '/rest/v1/rpc/customer_order_courier_contact') {
          return jsonResponse(null);
        }
        final select = request.url.queryParameters['select']!;
        selections.add(select);
        expect(request.url.queryParameters['id'], 'eq.$orderId');
        if (select.contains('has_payment_receipt')) {
          return jsonResponse({
            'code': '42703',
            'message': 'column orders.has_payment_receipt does not exist',
            'hint': null,
            'details': null,
          }, status: 400);
        }
        return jsonResponse([orderRow('received')..['receipt_url'] = 'image']);
      });
      expect((await source.find(ownerId, orderId))?.hasPaymentReceipt, isTrue);
      expect((await source.find(ownerId, orderId))?.hasPaymentReceipt, isTrue);
      expect(
        selections.where((value) => value.contains('receipt_url')),
        hasLength(2),
      );
      expect(
        selections.where((value) => value.contains('has_payment_receipt')),
        hasLength(1),
      );
    },
  );

  test(
    'tracks dashboard stages while isolating the courier GPS lookup',
    () async {
      var status = 'received';
      var gpsCalls = 0;
      var gpsUnavailable = false;
      var gpsUpdatedAt = DateTime.now();
      final source = feed((request) {
        if (request.url.path == '/rest/v1/orders') {
          expect(request.url.queryParameters['id'], 'eq.$orderId');
          expect(request.url.queryParameters['customer_id'], 'eq.$ownerId');
          return jsonResponse([orderRow(status)]);
        }
        if (request.url.path == '/rest/v1/rpc/customer_order_courier_contact') {
          return jsonResponse(null);
        }
        expect(request.url.path, '/rest/v1/courier_locations');
        expect(request.url.queryParameters['courier_id'], 'eq.$courierId');
        gpsCalls++;
        if (gpsUnavailable) {
          return jsonResponse({'message': 'unavailable'}, status: 403);
        }
        return jsonResponse([
          {
            'latitude': 30.04,
            'longitude': 31.23,
            'is_online': true,
            'updated_at': gpsUpdatedAt.toIso8601String(),
          },
        ]);
      });
      for (final (saved, expected) in [
        ('received', OrderStatus.received),
        ('preparing', OrderStatus.preparing),
        ('ready', OrderStatus.ready),
        ('assigned', OrderStatus.ready),
      ]) {
        status = saved;
        expect((await source.find(ownerId, orderId))?.status, expected);
      }
      expect(gpsCalls, 0);
      status = 'picked_up';
      var order = (await source.find(ownerId, orderId))!;
      expect(order.status, OrderStatus.withCourier);
      expect(order.courierLat, 30.04);
      gpsUpdatedAt = DateTime.now().subtract(const Duration(minutes: 8));
      expect(
        (await source.find(ownerId, orderId))?.hasLiveCourierLocation,
        isFalse,
      );
      gpsUnavailable = true;
      status = 'with_courier';
      order = (await source.find(ownerId, orderId))!;
      expect(order.status, OrderStatus.withCourier);
      expect(order.hasLiveCourierLocation, isFalse);
      status = 'delivered';
      order = (await source.find(ownerId, orderId))!;
      expect(order.status, OrderStatus.delivered);
      expect(order.isPaymentConfirmed, isTrue);
      expect(order.hasLiveCourierLocation, isFalse);
      expect(gpsCalls, 3);
    },
  );

  test(
    'uses the assigned courier profile and refreshes on reassignment',
    () async {
      var assigned = courierId;
      var status = 'assigned';
      final lookups = <String?>[];
      final source = feed((request) {
        if (request.url.path == '/rest/v1/orders') {
          return jsonResponse([
            orderRow(status)
              ..['courier_id'] = assigned
              ..['courier_phone'] = '01200000000',
          ]);
        }
        expect(request.url.path, '/rest/v1/rpc/customer_order_courier_contact');
        expect(request.method, 'POST');
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        expect(body.keys, ['p_order_id']);
        lookups.add(body['p_order_id'] as String?);
        if (assigned != courierId) {
          return jsonResponse({'message': 'unavailable'}, status: 403);
        }
        return jsonResponse({
          'courier_id': assigned,
          'avatar_url': 'https://media.example/courier.jpg',
          'phone': '01000000000',
        });
      });

      expect((await source.load(ownerId)).single.courierAvatarUrl, isNull);
      expect(lookups, isEmpty);
      final order = (await source.find(ownerId, orderId))!;
      expect(order.courierAvatarUrl, 'https://media.example/courier.jpg');
      expect(order.courierPhone, '+201000000000');
      await source.find(ownerId, orderId);
      expect(lookups, [orderId]);

      assigned = '44444444-4444-4444-4444-444444444444';
      final reassigned = (await source.find(ownerId, orderId))!;
      expect(reassigned.courierAvatarUrl, isNull);
      expect(reassigned.courierPhone, '01200000000');
      expect(lookups, [orderId, orderId]);

      status = 'delivered';
      expect((await source.find(ownerId, orderId))?.courierAvatarUrl, isNull);
      expect(lookups, hasLength(2));
    },
  );
}
