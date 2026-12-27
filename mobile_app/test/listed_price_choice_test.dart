import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/models/product_model.dart';

ProductModel product(double price, List<Map<String, dynamic>> options) =>
    ProductModel.fromMap({
      'id': 'p1',
      'store_id': 's1',
      'name': 'جبنة شيدر',
      'price': price,
      'options': [
        {
          'id': 'g1',
          'type': 'radio',
          'title': 'الوزن / الحجم',
          'required': true,
          'groupType': 'size',
          'selectionType': 'single',
          'options': options,
        },
      ],
    });

void main() {
  test('names the weight the listed price buys (full prices)', () {
    final cheddar = product(80, [
      {
        'id': 'a',
        'name': 'تمن كيلو (125 جم)',
        'price': 0,
        'priceValue': 80,
        'pricingMode': 'override',
      },
      {
        'id': 'b',
        'name': 'ربع كيلو (250 جم)',
        'price': 80,
        'priceValue': 160,
        'pricingMode': 'override',
        'isDefault': true,
      },
    ]);
    expect(cheddar.listedPriceChoice, 'تمن كيلو (125 جم)');
  });

  test('names the size the listed price buys (additions)', () {
    final meal = product(50, [
      {'id': 'a', 'name': 'صغير', 'price': 0},
      {'id': 'b', 'name': 'كبير', 'price': 20},
    ]);
    expect(meal.listedPriceChoice, 'صغير');
  });

  test('says nothing when every choice costs the same or none matches', () {
    final same = product(30, [
      {'id': 'a', 'name': 'حار', 'price': 0},
      {'id': 'b', 'name': 'عادي', 'price': 0},
    ]);
    expect(same.listedPriceChoice, isNull);
    final none = product(99, [
      {'id': 'a', 'name': 'ربع', 'priceValue': 100, 'pricingMode': 'override'},
      {'id': 'b', 'name': 'نص', 'priceValue': 200, 'pricingMode': 'override'},
    ]);
    expect(none.listedPriceChoice, isNull);
  });
}
