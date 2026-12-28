import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/widgets/app_image.dart';
import 'package:sangoub_customer_app/widgets/customer_campaign_tile.dart';
import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);
  for (final scale in [1.0, 1.7]) {
    testWidgets(
      'admin campaign text and button fit at scale $scale without an image',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.lightTheme,
            home: Scaffold(
              body: MediaQuery(
                data: const MediaQueryData().copyWith(
                  textScaler: TextScaler.linear(scale),
                ),
                child: SizedBox(
                  width: 328,
                  height: CustomerCampaignTile.heightFor(
                    TextScaler.linear(scale),
                  ),
                  child: const CustomerCampaignTile(
                    campaign: {
                      'title': 'عنوان طويل لاختبار الحملة بصورة معزولة',
                      'subtitle': 'وصف الحملة',
                      'tag': 'وسم الحملة',
                      'btnText': 'تسوق الآن',
                      'badgeColor': '#008800',
                    },
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.text('عنوان طويل لاختبار الحملة بصورة معزولة'),
          findsOneWidget,
        );
        expect(find.text('وصف الحملة'), findsOneWidget);
        expect(find.text('تسوق الآن ←'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }
  testWidgets(
    'hideOverlay does not inject a text or button over a display-only campaign',
    (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: SizedBox(
            width: 328,
            height: 120,
            child: CustomerCampaignTile(
              campaign: {
                'hideOverlay': true,
                'title': 'عنوان مخفي',
                'btnText': 'زر مخفي',
              },
            ),
          ),
        ),
      );
      expect(find.text('عنوان مخفي'), findsNothing);
      expect(find.text('زر مخفي ←'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );
  test('sliderHeightFor maintains fixed 2:1 ratio for rendered slot width', () {
    expect(
      CustomerCampaignTile.sliderHeightFor(390, TextScaler.noScaling),
      closeTo(175.4, 0.01),
    );
    expect(
      CustomerCampaignTile.sliderHeightFor(480, TextScaler.noScaling),
      closeTo(216.8, 0.01),
    );
    expect(
      CustomerCampaignTile.sliderHeightFor(390, const TextScaler.linear(3.0)),
      closeTo(264.0, 0.01),
    );
  });
  testWidgets('banner image uses BoxFit.cover without blurred backdrop', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: SizedBox(
          width: 350,
          height: 175,
          child: CustomerCampaignTile(
            campaign: {
              'hideOverlay': true,
              'imageUrl':
                  'https://sangoub.el7lm.com/api/catalog-images?key=test.webp',
            },
          ),
        ),
      ),
    );
    final image = tester.widget<AppImage>(find.byKey(const Key('campaign-image')));
    expect(image.fit, BoxFit.cover);
    expect(find.byKey(const Key('campaign-backdrop')), findsNothing);
  });
}
