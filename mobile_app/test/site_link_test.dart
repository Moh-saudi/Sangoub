import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/site_link.dart';

void main() {
  const id = 'ab000000-0000-4000-8000-000000000004';
  const other = 'cd000000-0000-4000-8000-000000000009';
  const site = 'https://sangoub.el7lm.com';

  SiteLink? link(String path) => siteLinkFor(Uri.parse('$site$path'));

  test('a card payment return opens the site order, not Geidea\'s', () {
    expect(
      link(
        '/checkout/success?orderId=$id&orderId=$other&responseCode=000',
      )?.paidOrderId,
      id,
    );
    expect(link('/checkout/success?orderId=bad')?.tab, 2);
  });

  test('store, product and offers addresses open those pages', () {
    final store = link('/stores/${id.toUpperCase()}')?.tap;
    expect(store?.screen, 'store');
    expect(store?.targetId, id);
    expect(link('/product/$id')?.tap?.screen, 'product');
    expect(link('/products/$id/')?.tap?.targetId, id);
    expect(link('/offers')?.tap?.screen, 'offers');
  });

  test('page addresses select the matching tab', () {
    expect(link('/stores')?.tab, 1);
    expect(link('/my-orders')?.tab, 2);
    expect(link('/account')?.tab, 3);
  });

  test('other addresses open the home page', () {
    for (final path in ['/', '/stores/not-an-id', '/admin', '/stores/$id/x']) {
      expect(link(path), isNull, reason: path);
    }
    expect(siteLinkFor(Uri.parse('com.el7lm.sangoub://stores/$id')), isNull);
  });
}
