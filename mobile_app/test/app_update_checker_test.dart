import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/app_update_checker.dart';

void main() {
  test('reads the published build and asks only older builds to update', () {
    final info = AppVersionInfo.fromJson({
      'latestBuild': 27,
      'minimumBuild': 20,
      'storeUrl': 'https://play.google.com/store/apps/details?id=com.el7lm.sangoub',
    })!;
    expect(info.newerThan(26), isTrue);
    expect(info.newerThan(27), isFalse);
    expect(info.requires(19), isTrue);
    expect(info.requires(26), isFalse);
  });

  test('ignores a file that does not point at Google Play', () {
    expect(AppVersionInfo.fromJson({'latestBuild': 27, 'storeUrl': 'https://example.com/app.apk'}), isNull);
    expect(AppVersionInfo.fromJson({'latestBuild': '27', 'storeUrl': 'https://play.google.com/x'}), isNull);
    expect(AppVersionInfo.fromJson(null), isNull);
  });
}
