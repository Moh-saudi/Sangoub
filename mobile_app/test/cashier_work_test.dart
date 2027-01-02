import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:sangoub_customer_app/core/services/cashier_service.dart';
import 'package:sangoub_customer_app/screens/cashier/cashier_work_screen.dart';

import 'bundled_fonts.dart';

final _now = DateTime(2026, 12, 28, 15);

WorkReport _report() => WorkReport.fromMap({
  'staff': [
    {
      'accepted': 3,
      'ready': 2,
      'handedOver': 2,
      'courierRequests': 1,
      'amount': 245.5,
      'avgPrepMinutes': 11.6,
    },
  ],
  'orders': [
    {
      'orderId': 'o1',
      'orderNumber': '1042',
      'createdAt': '2026-12-28T10:00:00Z',
      'amount': 120,
      'acceptedBy': {'name': 'سارة', 'at': '2026-12-28T10:01:00Z'},
      'readyBy': {'name': 'سارة', 'at': '2026-12-28T10:13:00Z'},
      'courierName': 'محمود',
      'prepMinutes': 12,
    },
  ],
});

void _phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  setUpAll(loadBundledTestFonts);
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  testWidgets('shows the totals and each order with who did what', (
    tester,
  ) async {
    _phone(tester);
    final asked = <(DateTime, DateTime)>[];
    await tester.pumpWidget(
      MaterialApp(
        home: CashierWorkScreen(
          storeName: 'هايبر وان',
          now: () => _now,
          load: (from, to) async {
            asked.add((from, to));
            return _report();
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(asked.single, (DateTime(2026, 12, 28), DateTime(2026, 12, 29)));
    expect(find.text('245.50 ج.م'), findsOneWidget);
    expect(find.textContaining('متوسط التجهيز 12 دقيقة'), findsOneWidget);
    expect(find.text('#1042'), findsOneWidget);
    expect(find.textContaining('استلام: سارة'), findsOneWidget);
    expect(find.textContaining('المندوب محمود'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('work-week')));
    await tester.pumpAndSettle();
    expect(asked.last, (DateTime(2026, 12, 22), DateTime(2026, 12, 29)));
  });

  testWidgets('an empty day says so', (tester) async {
    _phone(tester);
    await tester.pumpWidget(
      MaterialApp(
        home: CashierWorkScreen(
          storeName: 'هايبر وان',
          now: () => _now,
          load: (_, _) async => WorkReport.fromMap(const {}),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('لا توجد طلبات'), findsOneWidget);
  });
}
