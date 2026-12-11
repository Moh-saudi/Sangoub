import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/widgets/customer_skeleton.dart';

import 'bundled_fonts.dart';

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('screen skeletons fit a narrow RTL viewport and stay static', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(320, 568));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final semantics = tester.ensureSemantics();

    try {
      for (final layout in CustomerSkeletonLayout.values) {
        await tester.pumpWidget(
          Directionality(
            textDirection: TextDirection.rtl,
            child: CustomerSkeleton(layout: layout, label: 'جارٍ التحميل'),
          ),
        );
        await tester.pumpAndSettle(
          const Duration(milliseconds: 16),
          EnginePhase.sendSemanticsUpdate,
          const Duration(seconds: 1),
        );
        expect(find.byType(SkeletonShape), findsWidgets, reason: layout.name);
        if (layout == CustomerSkeletonLayout.home) {
          expect(
            find.byWidgetPredicate(
              (widget) =>
                  widget is SkeletonShape &&
                  widget.width == AppTheme.storeLogoSize &&
                  widget.height == AppTheme.storeLogoSize &&
                  widget.radius == AppTheme.storeLogoRadius,
            ),
            findsNWidgets(3),
          );
        }
        expect(find.bySemanticsLabel('جارٍ التحميل'), findsOneWidget);
        expect(tester.takeException(), isNull, reason: layout.name);
        expect(tester.binding.hasScheduledFrame, isFalse, reason: layout.name);
      }
    } finally {
      semantics.dispose();
    }
  });

  testWidgets('inline skeletons use their parent scroll view', (tester) async {
    await tester.pumpWidget(
      const Directionality(
        textDirection: TextDirection.rtl,
        child: SingleChildScrollView(
          child: Column(
            children: [
              CustomerSkeleton(
                layout: CustomerSkeletonLayout.products,
                label: 'جارٍ تحميل المنتجات',
                inline: true,
              ),
              CustomerSkeleton(
                layout: CustomerSkeletonLayout.coupons,
                label: 'جارٍ تحميل الكوبونات',
                inline: true,
              ),
              CustomerSkeleton(
                layout: CustomerSkeletonLayout.legal,
                label: 'جارٍ تحميل السياسات',
                inline: true,
              ),
            ],
          ),
        ),
      ),
    );
    expect(find.byType(Scrollable), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
