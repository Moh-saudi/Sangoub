import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/api_service.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/providers/cart_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _CouponApi extends Fake implements ApiService {
  final requests = <Completer<Map<String, dynamic>>>[];

  @override
  Future<Map<String, dynamic>> quoteOrder({
    required String profileName,
    required String phone,
    required String ministry,
    required String floorNumber,
    required String roomNumber,
    required List<Map<String, dynamic>> items,
    required String paymentMethod,
    String? couponCode,
    String? notes,
    double? latitude,
    double? longitude,
  }) {
    final request = Completer<Map<String, dynamic>>();
    requests.add(request);
    return request.future;
  }
}

Future<bool> _apply(CartProvider cart, String code) => cart.applyCoupon(
  code,
  profileName: 'Test customer',
  phone: '01200000000',
  ministry: 'Test address',
  floorNumber: 'غير محدد',
  roomNumber: 'غير محدد',
  paymentMethod: 'cash',
);

void main() {
  late _CouponApi api;
  late CartProvider cart;

  setUp(() {
    api = _CouponApi();
    cart = CartProvider(api: api);
    cart.addItem(id: 'line', name: 'Test item', price: 20, storeId: 'store');
  });
  tearDown(() => cart.dispose());

  test(
    'cart restores options and stays isolated across account changes',
    () async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final guest = CartProvider(preferences: prefs)..setAccount(null);
      addTearDown(guest.dispose);
      guest.addProduct(
        const ProductModel(
          id: 'water',
          name: 'مياه',
          storeId: 'store',
          description: '',
          price: 5,
          storeName: 'متجر',
          category: 'عام',
        ),
        quantity: 2,
        options: {'الحجم': 'كبير'},
        notes: 'private note',
      );
      final restored = CartProvider(preferences: prefs)..setAccount(null);
      addTearDown(restored.dispose);
      expect(restored.subtotal, 10);
      expect(restored.items.values.single.selectedOptions, {'الحجم': 'كبير'});
      expect(restored.items.values.single.notes, isNull);
      restored.setAccount('customer-a');
      expect(restored.itemCount, 2);
      final signedInRestart = CartProvider(preferences: prefs)
        ..setAccount('customer-a');
      addTearDown(signedInRestart.dispose);
      expect(signedInRestart.itemCount, 2);
      signedInRestart.setAccount('customer-b');
      expect(signedInRestart.itemCount, 0);
      signedInRestart.setAccount(null);
      expect(signedInRestart.itemCount, 0);
    },
  );

  test('changing quantity invalidates a previously quoted discount', () async {
    final first = _apply(cart, '  ten ');
    api.requests.single.complete({
      'quote': {'discount': 2},
    });
    expect(await first, isTrue);
    expect(cart.couponCode, 'TEN');
    expect(cart.discount, 2);

    cart.setItemQuantity('line', 2);
    expect(cart.discount, 0);
    expect(cart.couponCode, isNull);
    expect(cart.couponError, contains('أعد تطبيق كود الخصم'));

    final second = _apply(cart, 'TEN');
    api.requests.last.complete({
      'quote': {'discount': 4},
    });
    expect(await second, isTrue);
    expect(cart.discount, 4);
    expect(cart.couponError, isNull);
  });

  test('late coupon quotes cannot update a changed or emptied cart', () async {
    final changed = _apply(cart, 'FIRST');
    cart.setItemQuantity('line', 2);
    final latest = _apply(cart, 'SECOND');
    api.requests.last.complete({
      'quote': {'discount': 4},
    });
    expect(await latest, isTrue);
    api.requests.first.complete({
      'quote': {'discount': 2},
    });
    expect(await changed, isFalse);
    expect(cart.couponCode, 'SECOND');
    expect(cart.discount, 4);

    final removed = _apply(cart, 'THIRD');
    cart.removeItem('line');
    api.requests.last.completeError(Exception('كود الخصم غير صالح'));
    expect(await removed, isFalse);
    expect(cart.couponCode, isNull);
    expect(cart.discount, 0);
    expect(cart.couponError, isNull);
  });

  test('clearing the signed-out session also clears the delivery address', () {
    cart.setDeliveryLocation(
      address: 'Test address',
      details: 'Test building',
      latitude: 30,
      longitude: 31,
    );
    cart.clearCart();
    expect(cart.selectedAddressLine, 'Test address');
    cart.clearCustomerSession();
    expect(cart.items, isEmpty);
    expect(cart.selectedMinistry, isEmpty);
    expect(cart.selectedAddressLine, isEmpty);
    expect(cart.selectedBuildingDetails, isEmpty);
    expect(cart.selectedLatitude, isNull);
    expect(cart.selectedLongitude, isNull);
  });
}
