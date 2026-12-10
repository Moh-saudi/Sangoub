import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/product_model.dart';
import 'package:sangoub_customer_app/models/customer_product_filter.dart';

ProductModel row({
  String id = 'isolated',
  String storeId = 'isolated',
  String brand = '',
  String category = 'مشروبات',
  String categoryId = '',
  String status = '',
  bool inStock = true,
  double price = 50,
  double original = 100,
}) => ProductModel(
  id: id,
  storeId: storeId,
  storeName: '',
  name: 'اسم',
  description: '',
  price: price,
  originalPrice: original,
  category: category,
  categoryId: categoryId,
  brand: brand,
  offerStatus: status,
  inStock: inStock,
);
void main() {
  test(
    'related products match the category before preferring the same store',
    () {
      final product = row(category: 'خضروات', categoryId: 'produce');
      final otherStore = row(
        id: 'cucumber',
        storeId: 'other',
        categoryId: 'produce',
      );
      final sameStore = row(id: 'carrots', category: ' خضروات ');
      expect(
        CustomerProductFilter.related(product, [
          product,
          row(id: 'detergent', category: 'منظفات'),
          otherStore,
          row(id: 'stocked-out', categoryId: 'produce', inStock: false),
          row(
            id: 'different-category-id',
            category: 'خضروات',
            categoryId: 'other',
          ),
          sameStore,
        ]),
        [sameStore, otherStore],
      );
      expect(
        CustomerProductFilter.related(row(category: 'عام'), [
          row(id: 'another-uncategorized-product', category: 'عام'),
        ]),
        isEmpty,
      );
    },
  );

  test('offer filter excludes closed stores and unapproved offers', () {
    expect(CustomerProductFilter.offer(row(), storeClosed: false), true);
    expect(CustomerProductFilter.offer(row(), storeClosed: true), false);
    for (final status in ['pending_approval', 'rejected']) {
      expect(
        CustomerProductFilter.offer(row(status: status), storeClosed: false),
        false,
      );
    }
  });
  test('offer sort uses exact percentage then absolute saving', () {
    final low = row(price: 50, original: 100),
        high = row(price: 100, original: 200);
    expect(CustomerProductFilter.compareOffers(high, low), lessThan(0));
    expect(
      CustomerProductFilter.compareOffers(row(price: 1, original: 10), high),
      lessThan(0),
    );
  });
  test('decodes Supabase workflow dates, status and scoped priority', () {
    ProductModel offer(
      String placement,
      int priority, {
      bool available = true,
    }) => ProductModel.fromMap({
      'price': 75,
      'original_price': 100,
      'is_available': available,
      'offer_title':
          'توفير[[SNG_OFFER:{"status":"approved",'
          '"placement":"$placement","priority":$priority,'
          '"start":"2026-12-04","end":"2026-12-04",'
          '"submittedAt":"2026-11-30T09:00:00Z"}]]',
    }).withStoreName('متجر');
    final both = offer('both_top', 2);
    final global = offer('global_top20', 1);
    final store = offer('store_top', 1);
    final start = DateTime.utc(2026, 12, 3, 22);
    final end = DateTime.utc(2026, 12, 4, 22);
    expect(both.offerTitle, 'توفير');
    expect(both.offerSubmittedAt, '2026-11-30T09:00:00Z');
    expect(
      both.offerIsActiveAt(start.subtract(const Duration(seconds: 1))),
      false,
    );
    expect(both.offerIsActiveAt(start), true);
    expect(both.offerIsActiveAt(end), false);
    expect(
      offer('both_top', 1, available: false).offerIsActiveAt(start),
      false,
    );
    final pending = ProductModel.fromMap({
      'offer_title': 'توفير[[SNG_OFFER:invalid',
      'price': 100,
      'original_price': 100,
    });
    expect(pending.offerTitle, 'توفير');
    expect(pending.offerStatus, 'pending_approval');
    expect(
      CustomerProductFilter.compareOfferPlacement(global, both),
      lessThan(0),
    );
    expect(
      CustomerProductFilter.compareOfferPlacement(store, both),
      greaterThan(0),
    );
    expect(
      CustomerProductFilter.compareOfferPlacement(store, both, forStore: true),
      lessThan(0),
    );
  });
  test(
    'search matches brand, category id and discount keywords; fast uses web categories',
    () {
      final product = row(brand: 'علامة مميزة');
      expect(CustomerProductFilter.search(product, 'مميزة'), true);
      expect(CustomerProductFilter.search(product, 'عروض'), true);
      expect(CustomerProductFilter.search(product, 'غير موجود'), false);
      expect(CustomerProductFilter.fast(product), true);
      expect(CustomerProductFilter.fast(row(category: 'منظفات')), false);
      final mapped = ProductModel.fromMap({
        'id': 'isolated',
        'brand_name': 'علامة',
        'offer_title': 'عرض',
        'offer_status': 'pending_approval',
      }).withStoreName('متجر');
      expect(mapped.brand, 'علامة');
      expect(mapped.offerTitle, 'عرض');
      expect(mapped.offerStatus, 'pending_approval');
    },
  );
}
