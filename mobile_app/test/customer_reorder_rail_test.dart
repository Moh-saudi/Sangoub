import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/order_model.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/widgets/customer_reorder_rail.dart';

OrderModel order(String id, String status, String date, List<String> items) =>
    OrderModel.fromMap({
      'id': id,
      'orderNumber': id,
      'status': status,
      'customer_id': 'owner',
      'createdAt': date,
      'restaurantName': 'متجر',
      'storeIds': ['store'],
      'subtotal': 10,
      'total': 10,
      'items': [
        for (final item in items)
          {
            'product': {'id': item, 'name': item, 'price': 10},
            'quantity': 1,
          },
      ],
    });

ProductModel product(String id, {bool inStock = true}) => ProductModel(
  id: id,
  storeId: 'store',
  storeName: 'متجر',
  name: id,
  description: '',
  price: 10,
  category: 'c',
  inStock: inStock,
);

void main() {
  test(
    'order again lists delivered items, newest first, once, still on sale',
    () {
      final catalog = {
        for (final id in ['old', 'new', 'both', 'cancelled']) id: product(id),
        'sold-out': product('sold-out', inStock: false),
      };
      final picked = CustomerReorderRail.pick([
        order('a', 'delivered', '2026-11-01T09:00:00Z', ['old', 'both']),
        order('b', 'delivered', '2026-12-01T09:00:00Z', [
          'new',
          'both',
          'sold-out',
          'removed',
        ]),
        order('c', 'cancelled', '2026-12-05T09:00:00Z', ['cancelled']),
      ], (id) => catalog[id]);
      expect(picked.map((p) => p.id), ['new', 'both', 'old']);
    },
  );
}
