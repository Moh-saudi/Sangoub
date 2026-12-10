import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/models/store_model.dart';
import 'package:sangoub_customer_app/widgets/merchant_logo_card.dart';
import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);
  for (final status in ['closed', 'busy', 'open']) {
    for (final scale in [1.0, 2.0]) {
      testWidgets(
        'rounded store logo and name fit with $status status at scale $scale',
        (tester) async {
          var opened = 0;
          final store = StoreModel(
            id: 'isolated',
            name: 'متجر اسم طويل لاختبار الالتفاف معزول',
            status: status,
            logoUrl: 'assets/images/google_logo.png',
          );
          await tester.pumpWidget(
            MaterialApp(
              theme: AppTheme.lightTheme,
              home: Directionality(
                textDirection: TextDirection.rtl,
                child: Scaffold(
                  body: MediaQuery(
                    data: const MediaQueryData().copyWith(
                      textScaler: TextScaler.linear(scale),
                    ),
                    child: Center(
                      child: SizedBox(
                        width: AppTheme.storeTileWidth,
                        height: AppTheme.logoTileHeight(
                          TextScaler.linear(scale),
                        ),
                        child: MerchantLogoCard(
                          store: store,
                          onTap: () {
                            opened++;
                          },
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
          final logo = find.byType(ClipRRect);
          final name = find.text(store.name);
          expect(logo, findsOneWidget);
          expect(
            tester.getSize(logo),
            const Size.square(AppTheme.storeLogoSize),
          );
          expect(
            tester.getTopLeft(name).dy,
            greaterThan(tester.getBottomLeft(logo).dy),
          );
          final semantics = tester.ensureSemantics();
          try {
            await tester.pump();
            expect(
              find.bySemanticsLabel('${store.name}، ${store.statusLabel}'),
              findsOneWidget,
            );
          } finally {
            semantics.dispose();
          }
          await tester.tap(name);
          expect(opened, 1);
          expect(tester.takeException(), isNull);
        },
      );
    }
  }
}
