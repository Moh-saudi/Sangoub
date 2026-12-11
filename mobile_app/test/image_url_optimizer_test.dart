import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/utils/image_url_optimizer.dart';

void main() {
  test('unsplash photos are requested at the slot width as WebP', () {
    final uri = Uri.parse(
      'https://images.unsplash.com/photo-123?w=600&auto=format&fit=crop&q=80',
    );
    final out = ImageUrlOptimizer.forWidth(uri, 384);
    expect(out.queryParameters['w'], '384');
    expect(out.queryParameters['q'], '70');
    expect(out.queryParameters['fm'], 'webp');
    expect(out.queryParameters['fit'], 'crop');
    expect(out.queryParameters.containsKey('auto'), isFalse);
  });

  test('widths are clamped and unknown widths use a sane default', () {
    final uri = Uri.parse('https://images.unsplash.com/photo-1');
    expect(ImageUrlOptimizer.forWidth(uri, 10).queryParameters['w'], '96');
    expect(ImageUrlOptimizer.forWidth(uri, 5000).queryParameters['w'], '1600');
    expect(ImageUrlOptimizer.forWidth(uri, null).queryParameters['w'], '800');
  });

  test('other hosts are left untouched', () {
    final uri = Uri.parse(
      'https://example.supabase.co/storage/v1/object/public/a/b.png?x=1',
    );
    expect(ImageUrlOptimizer.forWidth(uri, 300), uri);
  });
}
