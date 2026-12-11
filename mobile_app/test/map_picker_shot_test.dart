import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sangoub_customer_app/core/services/delivery_service_coverage.dart';
import 'package:sangoub_customer_app/core/theme/app_theme.dart';
import 'package:sangoub_customer_app/widgets/map_address_picker.dart';

import 'bundled_fonts.dart';

const _shots = bool.fromEnvironment('VOLT_SHOTS');

void main() {
  setUpAll(loadBundledTestFonts);

  testWidgets('the point picker tags a pin outside the zones', (tester) async {
    tester.view.physicalSize = const Size(390, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final coverage = DeliveryServiceCoverage.fromConfig({
      'strictMode': true,
      'outsideMessage': '',
      'zones': [
        {
          'id': 'z',
          'name': 'المرحلة الأولى',
          'city': 'زهرة العاصمة',
          'type': 'circle',
          'center': [30.1235, 31.732],
          'radiusMeters': 2200,
          'active': true,
        },
      ],
    });
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        debugShowCheckedModeBanner: false,
        builder: (context, page) =>
            Directionality(textDirection: TextDirection.rtl, child: page!),
        home: MapAddressPickerScreen(
          initialLat: 30.16,
          initialLng: 31.62,
          heading: 'من أين يستلم المندوب؟',
          compact: true,
          coverage: coverage,
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('خارج النطاق'), findsOneWidget);
    expect(find.text('تأكيد النقطة'), findsOneWidget);
    if (_shots) {
      await expectLater(
        find.byType(MaterialApp),
        matchesGoldenFile('volt_shots/map_picker.png'),
      );
    }
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 2));
  });
}
