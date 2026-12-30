import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/providers/app_config_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

Map<String, dynamic> _campaign(String id, {int priority = 1}) => {
  'id': id,
  'enabled': true,
  'priority': priority,
  'title': id,
  'imageUrl': 'https://sangoub.el7lm.com/api/catalog-images?key=$id.webp',
  'targetType': 'offers',
  'targetId': '',
  'startsAt': DateTime.now()
      .toUtc()
      .subtract(const Duration(hours: 1))
      .toIso8601String(),
  'endsAt': DateTime.now()
      .toUtc()
      .add(const Duration(days: 1))
      .toIso8601String(),
};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'restores cached banners synchronously before refresh completes',
    () async {
      final cachedContent = {
        'config': {
          'sections': [
            {'type': 'slider', 'enabled': true},
            {'type': 'stores', 'enabled': true},
          ],
          'maxSlides': 6,
          'sliderMode': 'automatic',
        },
        'campaigns': [_campaign('cached-slide-1')],
      };
      SharedPreferences.setMockInitialValues({
        'sangoub_app_content_v1': jsonEncode(cachedContent),
      });
      final prefs = await SharedPreferences.getInstance();
      final completer = Completer<Object?>();

      final config = AppConfigProvider(
        preferences: prefs,
        loadContent: () => completer.future,
      );

      // Available immediately on frame 0 before the network completes.
      expect(config.offersBanners.map((c) => c['id']), ['cached-slide-1']);
      expect(config.isLoading, isFalse);
      expect(config.isFetching, isTrue);

      completer.complete({
        'config': cachedContent['config'],
        'campaigns': [_campaign('fresh-slide-2')],
        'gallery': [
          {'id': 'admin-only-1'},
        ],
        'productGallery': [
          {'id': 'admin-only-2'},
        ],
      });
      await Future<void>.delayed(Duration.zero);

      expect(config.isFetching, isFalse);
      expect(config.offersBanners.map((c) => c['id']), ['fresh-slide-2']);

      final savedRaw = prefs.getString('sangoub_app_content_v1');
      expect(savedRaw, isNotNull);
      final saved = jsonDecode(savedRaw!) as Map<String, dynamic>;
      expect(saved.containsKey('gallery'), isFalse);
      expect(saved.containsKey('productGallery'), isFalse);
      expect(
        (saved['campaigns'] as List).map((item) => (item as Map)['id']),
        ['fresh-slide-2'],
      );
      config.dispose();
    },
  );

  test('isFetching starts false after refresh completes with error', () async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();

    final config = AppConfigProvider(
      preferences: prefs,
      loadContent: () async => throw Exception('offline'),
    );
    await Future<void>.delayed(Duration.zero);

    expect(config.isFetching, isFalse);
    expect(config.isLoading, isFalse);
    expect(config.errorMessage, isNotNull);
    config.dispose();
  });
}
